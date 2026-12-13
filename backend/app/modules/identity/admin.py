"""Application administration routes reserved to explicitly provisioned superadmins."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import get_db_session
from app.modules.identity import access_admin
from app.modules.identity.permissions import Assignment, assignment_list
from app.modules.identity.dependencies import get_app_settings, require_csrf, require_superadmin
from app.modules.identity.invitations import (
    InvitationResponse,
    InviteRequest,
    describe_invitation,
    issue_invitation,
    lock_invitation,
)
from app.modules.identity.models import UserAccount, UserInvitation
from app.modules.identity.schemas import AuthenticatedUserResponse

router = APIRouter(
    prefix="/admin", tags=["administration"], dependencies=[Depends(require_superadmin)]
)


class AdminUserResponse(AuthenticatedUserResponse):
    is_superadmin: bool
    assignments: list[Assignment]


def describe_user(db: Session, user: UserAccount) -> AdminUserResponse:
    return AdminUserResponse(
        **AuthenticatedUserResponse.model_validate(user, from_attributes=True).model_dump(),
        is_superadmin=user.is_superadmin, assignments=assignment_list(db, user),
    )


@router.get("/users", response_model=list[AdminUserResponse])
def list_users(response: Response, db: Session = Depends(get_db_session)) -> list[AdminUserResponse]:
    response.headers["Cache-Control"] = "private, no-store"
    return [describe_user(db, user) for user in db.scalars(select(UserAccount).order_by(UserAccount.username))]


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
def save_user_access(user_id: UUID, payload: access_admin.UserAccessUpdate, response: Response,
                     actor: UserAccount = Depends(require_superadmin),
                     db: Session = Depends(get_db_session)) -> AdminUserResponse:
    response.headers["Cache-Control"] = "private, no-store"
    return describe_user(db, access_admin.update_user_access(db, actor, user_id, payload))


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
    invite = UserInvitation(email=payload.email)
    db.add(invite)
    return issue_invitation(db, invite, settings)


@router.post("/invitations/{invite_id}/resend", response_model=InvitationResponse, dependencies=[Depends(require_csrf)])
def resend_invitation(
    invite_id: UUID, response: Response, db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> InvitationResponse:
    response.headers["Cache-Control"] = "private, no-store"
    return issue_invitation(db, lock_invitation(db, invite_id), settings)


@router.post("/invitations/{invite_id}/revoke", response_model=InvitationResponse, dependencies=[Depends(require_csrf)])
def revoke_invitation(
    invite_id: UUID, response: Response, db: Session = Depends(get_db_session),
) -> InvitationResponse:
    response.headers["Cache-Control"] = "private, no-store"
    invite = lock_invitation(db, invite_id)
    invite.revoked_at = invite.revoked_at or datetime.now(UTC)
    db.commit()
    return describe_invitation(invite)
