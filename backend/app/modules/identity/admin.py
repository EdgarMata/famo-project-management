"""Application administration routes reserved to explicitly provisioned superadmins."""

import secrets
from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.identity import access_admin, lifecycle
from app.modules.identity.permissions import Assignment, RoleAssignment, assignment_list
from app.modules.identity.dependencies import get_app_settings, require_csrf, require_superadmin
from app.modules.identity.invitations import (
    InvitationResponse,
    InviteRequest,
    describe_invitation,
    issue_invitation,
    lock_email,
    lock_invitation,
    reject_registered_email,
)
from app.modules.identity.models import UserAccount, UserInvitation
from app.modules.identity.password import PasswordPolicyError, validate_password_policy
from app.modules.identity.schemas import AuthenticatedUserResponse
from app.modules.identity.security import validate_display_name
from app.modules.identity.service import create_user, revoke_user_sessions

router = APIRouter(
    prefix="/admin", tags=["administration"], dependencies=[Depends(require_superadmin)]
)


class AdminUserResponse(AuthenticatedUserResponse):
    is_superadmin: bool
    assignments: list[Assignment]
    email: str | None
    created_by: UUID | None
    created_at: datetime
    is_current: bool
    deletion_blocked_reason: str | None


class DirectUserRequest(InviteRequest):
    password: str = Field(min_length=1, max_length=1024)


class AccountStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: StrictBool


class UserProfileUpdate(InviteRequest):
    display_name: str = Field(max_length=120)
    assignments: list[Assignment] = Field(max_length=200)


class PasswordResetResponse(BaseModel):
    user: AdminUserResponse
    temporary_password: str


def describe_user(db: Session, user: UserAccount, actor: UserAccount) -> AdminUserResponse:
    return AdminUserResponse(
        **AuthenticatedUserResponse.model_validate(user, from_attributes=True).model_dump(),
        is_superadmin=user.is_superadmin, assignments=assignment_list(db, user),
        is_current=user.id == actor.id,
        deletion_blocked_reason="Conta da sessão atual." if user.id == actor.id else lifecycle.deletion_reason(db, user),
        email=user.email, created_by=user.created_by, created_at=user.created_at,
    )


@router.get("/users", response_model=list[AdminUserResponse])
def list_users(response: Response, actor: UserAccount = Depends(require_superadmin),
               db: Session = Depends(get_db_session)) -> list[AdminUserResponse]:
    response.headers["Cache-Control"] = "private, no-store"
    return [describe_user(db, user, actor) for user in db.scalars(select(UserAccount).order_by(UserAccount.username))]


@router.post("/users", status_code=201, response_model=AdminUserResponse, dependencies=[Depends(require_csrf)])
def create_direct_user(
    payload: DirectUserRequest, request: Request, response: Response,
    actor: UserAccount = Depends(require_superadmin), db: Session = Depends(get_db_session),
) -> AdminUserResponse:
    response.headers["Cache-Control"] = "private, no-store"
    lock_email(db, payload.email)
    reject_registered_email(db, payload.email)
    invite = db.scalar(select(UserInvitation).where(UserInvitation.email == payload.email))
    if invite is not None and describe_invitation(invite).status == "pending":
        raise AppError(status_code=409, code="invitation_pending", message="Já existe um convite pendente para este e-mail.")
    try:
        validate_password_policy(payload.password, settings=request.app.state.settings, username=payload.email)
        user = create_user(
            db, username=f"user-{uuid4().hex}", display_name=payload.email.split("@")[0],
            password=payload.password, password_service=request.app.state.password_service,
        )
    except PasswordPolicyError as exc:
        raise AppError(status_code=422, code="invalid_password", message=str(exc)) from exc
    user.email = payload.email
    user.created_by = actor.id
    user.must_change_password = True
    db.add(RoleAssignment(user_id=user.id, role="operator"))
    db.commit()
    return describe_user(db, user, actor)


@router.get("/permissions")
def get_permissions(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return access_admin.matrix(db)


@router.put("/permissions", dependencies=[Depends(require_csrf)])
def save_permissions(payload: access_admin.MatrixUpdate, response: Response,
                     actor: UserAccount = Depends(require_superadmin), db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return access_admin.update_matrix(db, actor, payload)


@router.get("/projects")
def get_projects(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return access_admin.projects(db)


@router.put("/projects/{project}/pole", dependencies=[Depends(require_csrf)])
def save_pole(project: str, payload: access_admin.PoleUpdate, response: Response,
              actor: UserAccount = Depends(require_superadmin), db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return access_admin.update_project_pole(db, actor, project, payload)


@router.put("/users/{user_id}/access", response_model=AdminUserResponse, dependencies=[Depends(require_csrf)])
def save_user_access(user_id: UUID, payload: access_admin.UserAccessUpdate, request: Request, response: Response,
                     actor: UserAccount = Depends(require_superadmin),
                     db: Session = Depends(get_db_session)) -> AdminUserResponse:
    response.headers["Cache-Control"] = "private, no-store"
    target = access_admin.update_user_access(db, actor, user_id, payload, request.state.correlation_id)
    return describe_user(db, target, actor)


@router.put("/users/{user_id}", response_model=AdminUserResponse, dependencies=[Depends(require_csrf)])
def update_user(user_id: UUID, payload: UserProfileUpdate, request: Request, response: Response,
                actor: UserAccount = Depends(require_superadmin),
                db: Session = Depends(get_db_session)) -> AdminUserResponse:
    response.headers["Cache-Control"] = "private, no-store"
    target = lifecycle.lock_target(db, actor, user_id)
    try:
        display_name = validate_display_name(payload.display_name)
    except ValueError as exc:
        raise AppError(status_code=422, code="invalid_display_name", message=str(exc)) from exc

    lock_email(db, payload.email)
    reject_registered_email(db, payload.email, exclude_user_id=target.id)
    invitation = db.scalar(
        select(UserInvitation).where(UserInvitation.email == payload.email).with_for_update()
    )
    if invitation is not None and describe_invitation(invitation).status == "pending":
        raise AppError(status_code=409, code="invitation_pending",
                       message="Já existe um convite pendente para este e-mail.")

    profile_changed = target.display_name != display_name or target.email != payload.email
    assignments_changed = access_admin.replace_user_assignments(db, target, payload.assignments)
    target.display_name = display_name
    target.email = payload.email
    if profile_changed or assignments_changed:
        lifecycle.audit(db, actor, target, "update_profile", request.state.correlation_id)
    db.commit()
    return describe_user(db, target, actor)


@router.post(
    "/users/{user_id}/password-reset",
    response_model=PasswordResetResponse,
    dependencies=[Depends(require_csrf)],
)
def reset_user_password(user_id: UUID, request: Request, response: Response,
                        actor: UserAccount = Depends(require_superadmin),
                        db: Session = Depends(get_db_session)) -> PasswordResetResponse:
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Pragma"] = "no-cache"
    target = lifecycle.lock_target(db, actor, user_id)
    temporary_password = secrets.token_urlsafe(48)
    password_service = request.app.state.password_service
    try:
        target.password_hash = password_service.hash_password(
            temporary_password,
            username=target.email or target.username,
        )
    except PasswordPolicyError as exc:
        raise AppError(
            status_code=500,
            code="password_reset_failed",
            message="Não foi possível gerar uma palavra-passe temporária.",
        ) from exc
    target.must_change_password = True
    revoke_user_sessions(db, user_id=target.id)
    lifecycle.audit(db, actor, target, "password_reset", request.state.correlation_id)
    db.commit()
    return PasswordResetResponse(
        user=describe_user(db, target, actor),
        temporary_password=temporary_password,
    )


@router.patch("/users/{user_id}/status", response_model=AdminUserResponse, dependencies=[Depends(require_csrf)])
def change_status(user_id: UUID, payload: AccountStatus, request: Request, response: Response,
                  actor: UserAccount = Depends(require_superadmin), db: Session = Depends(get_db_session)) -> AdminUserResponse:
    response.headers["Cache-Control"] = "private, no-store"
    target = lifecycle.lock_target(db, actor, user_id)
    lifecycle.set_active(db, actor, target, payload.active, request.state.correlation_id)
    db.commit()
    return describe_user(db, target, actor)


@router.delete("/users/{user_id}", status_code=204, dependencies=[Depends(require_csrf)])
def delete_user(user_id: UUID, request: Request, actor: UserAccount = Depends(require_superadmin),
                db: Session = Depends(get_db_session)) -> Response:
    lifecycle.delete_user(db, actor, user_id, request.state.correlation_id)
    return Response(status_code=204)


@router.get("/invitations", response_model=list[InvitationResponse])
def list_invitations(response: Response, db: Session = Depends(get_db_session)) -> list[InvitationResponse]:
    response.headers["Cache-Control"] = "private, no-store"
    return [describe_invitation(invite) for invite in db.scalars(
        select(UserInvitation).order_by(UserInvitation.issued_at.desc(), UserInvitation.id)
    )]


@router.post("/invitations", status_code=201, response_model=InvitationResponse, dependencies=[Depends(require_csrf)])
def create_invitation(
    payload: InviteRequest, response: Response, db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> InvitationResponse:
    response.headers["Cache-Control"] = "private, no-store"
    lock_email(db, payload.email)
    reject_registered_email(db, payload.email)
    invite = UserInvitation(email=payload.email)
    db.add(invite)
    return issue_invitation(db, invite, settings)


@router.post("/invitations/{invite_id}/resend", response_model=InvitationResponse, dependencies=[Depends(require_csrf)])
def resend_invitation(
    invite_id: UUID, response: Response, db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> InvitationResponse:
    response.headers["Cache-Control"] = "private, no-store"
    invite = lock_invitation(db, invite_id)
    lock_email(db, invite.email)
    reject_registered_email(db, invite.email)
    return issue_invitation(db, invite, settings)


@router.post("/invitations/{invite_id}/revoke", response_model=InvitationResponse, dependencies=[Depends(require_csrf)])
def revoke_invitation(
    invite_id: UUID, response: Response, db: Session = Depends(get_db_session),
) -> InvitationResponse:
    response.headers["Cache-Control"] = "private, no-store"
    invite = lock_invitation(db, invite_id)
    invite.revoked_at = invite.revoked_at or datetime.now(UTC)
    db.commit()
    return describe_invitation(invite)


@router.delete("/invitations/{invite_id}", status_code=204, dependencies=[Depends(require_csrf)])
def delete_invitation(invite_id: UUID, request: Request, actor: UserAccount = Depends(require_superadmin),
                      db: Session = Depends(get_db_session)) -> Response:
    lifecycle.confirm_admin(db, actor)
    invite = lock_invitation(db, invite_id)
    if describe_invitation(invite).status != "expired":
        raise AppError(status_code=409, code="invitation_not_expired",
                       message="Só é possível apagar convites expirados. Atualize a lista.")
    lifecycle.audit(db, actor, invite, "delete_expired", request.state.correlation_id)
    db.delete(invite)
    db.commit()
    return Response(status_code=204)
