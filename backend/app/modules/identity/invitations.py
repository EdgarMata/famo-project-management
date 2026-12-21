"""Issuance, delivery and atomic redemption of user invitations."""

from datetime import UTC, datetime, timedelta
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.identity.dependencies import reject_restricted_session, require_csrf
from app.modules.identity.invitation_mail import send_invitation
from app.modules.identity.permissions import RoleAssignment
from app.modules.identity.models import UserAccount, UserInvitation
from app.modules.identity.security import digest_opaque_token, generate_opaque_token
from app.modules.identity.service import DuplicateUsernameError, create_user

EMAIL_FORMAT = re.compile(
    r"[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
    r"@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?",
    re.ASCII,
)

router = APIRouter(prefix="/auth/invitations", tags=["invitations"])


class InviteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        # SMTP envelope uses ASCII. Normalize case before checking uniqueness.
        email = value.strip().lower()
        if not EMAIL_FORMAT.fullmatch(email) or len(email.split("@")[0]) > 64:
            raise ValueError("Introduza um endereço de e-mail válido.")
        return email


class AcceptInvitation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    username: str = Field(min_length=1, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=1024)
    password_confirmation: str = Field(min_length=1, max_length=1024)


class InvitationResponse(BaseModel):
    id: UUID
    email: str
    status: Literal["pending", "expired", "revoked", "accepted"]
    delivery: Literal["pending", "sent", "failed"]
    issued_at: datetime
    expires_at: datetime


class AcceptedInvitationResponse(BaseModel):
    username: str


def lock_email(db: Session, email: str) -> None:
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:email, 160014))"), {"email": email})


def reject_registered_email(
    db: Session,
    email: str,
    *,
    exclude_user_id: UUID | None = None,
) -> None:
    query = select(UserAccount.id).where(UserAccount.email == email)
    if exclude_user_id is not None:
        query = query.where(UserAccount.id != exclude_user_id)
    if db.scalar(query) is not None:
        raise AppError(status_code=409, code="email_taken", message="Já existe uma conta para este e-mail.")


def describe_invitation(invite: UserInvitation) -> InvitationResponse:
    state: Literal["pending", "expired", "revoked", "accepted"] = "pending"
    if invite.accepted_at is not None:
        state = "accepted"
    elif invite.revoked_at is not None:
        state = "revoked"
    elif invite.expires_at <= datetime.now(UTC):
        state = "expired"
    return InvitationResponse(
        id=invite.id, email=invite.email, status=state, delivery=invite.delivery,
        issued_at=invite.issued_at, expires_at=invite.expires_at,
    )


def lock_invitation(db: Session, invite_id: UUID) -> UserInvitation:
    invite = db.scalar(select(UserInvitation).where(UserInvitation.id == invite_id).with_for_update())
    if invite is None:
        raise AppError(status_code=404, code="invitation_not_found", message="Convite não encontrado.")
    if invite.accepted_at is not None:
        raise AppError(status_code=409, code="invitation_accepted", message="O convite já foi aceite.")
    return invite


def issue_invitation(db: Session, invite: UserInvitation, settings: Settings) -> InvitationResponse:
    """Commit the new digest before sending and only update its own delivery attempt."""
    raw_token = generate_opaque_token()
    digest = digest_opaque_token(raw_token)
    invite.token_digest = digest
    invite.issued_at = now = datetime.now(UTC)
    invite.expires_at = now + timedelta(hours=24)
    invite.revoked_at = None
    invite.delivery = "pending"
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            status_code=409, code="invitation_duplicate",
            message="Já existe um convite para este e-mail. Use a opção Reenviar.",
        ) from exc

    link = f"{settings.invitation_origin}/#convite={raw_token}"
    delivered = send_invitation(settings, invite.email, link)
    db.execute(update(UserInvitation).where(
        UserInvitation.id == invite.id,
        UserInvitation.token_digest == digest,
    ).values(delivery="sent" if delivered else "failed"))
    db.commit()
    db.refresh(invite)
    return describe_invitation(invite)


@router.post("/accept", response_model=AcceptedInvitationResponse, dependencies=[Depends(require_csrf), Depends(reject_restricted_session)])
def accept_invitation(
    payload: AcceptInvitation, request: Request, response: Response,
    db: Session = Depends(get_db_session),
) -> AcceptedInvitationResponse:
    response.headers["Cache-Control"] = "no-store"
    invite = db.scalar(select(UserInvitation).where(
        UserInvitation.token_digest == digest_opaque_token(payload.token)
    ).with_for_update())
    if invite is None or describe_invitation(invite).status != "pending":
        raise AppError(
            status_code=410, code="invitation_unavailable",
            message="Este convite é inválido, expirou ou já foi utilizado.",
        )
    lock_email(db, invite.email)
    reject_registered_email(db, invite.email)
    if payload.password != payload.password_confirmation:
        raise AppError(status_code=422, code="password_confirmation", message="As palavras-passe não coincidem.")
    try:
        user = create_user(
            db, username=payload.username, display_name=payload.display_name,
            password=payload.password, password_service=request.app.state.password_service,
        )
    except DuplicateUsernameError as exc:
        raise AppError(
            status_code=409, code="username_taken", message="Este nome de utilizador já está em uso.",
        ) from exc
    except ValueError as exc:
        raise AppError(status_code=422, code="invalid_account", message=str(exc)) from exc

    user.email = invite.email
    db.add(RoleAssignment(user_id=user.id, role="operator"))
    invite.accepted_at = datetime.now(UTC)
    invite.accepted_user_id = user.id
    db.commit()
    return AcceptedInvitationResponse(username=user.username)
