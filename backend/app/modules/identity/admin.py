"""Application administration routes reserved to explicitly provisioned superadmins."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db_session
from app.modules.identity.dependencies import require_superadmin
from app.modules.identity.models import UserAccount
from app.modules.identity.schemas import AuthenticatedUserResponse

router = APIRouter(
    prefix="/admin", tags=["administration"], dependencies=[Depends(require_superadmin)]
)


@router.get("/users", response_model=list[AuthenticatedUserResponse])
def list_users(response: Response, db: Session = Depends(get_db_session)) -> list[UserAccount]:
    response.headers["Cache-Control"] = "private, no-store"
    return list(db.scalars(select(UserAccount).order_by(UserAccount.username)))
