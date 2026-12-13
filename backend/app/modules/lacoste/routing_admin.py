"""Superadmin settings for poles, operations, templates and rules."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.db.session import get_db_session
from app.modules.identity.access_admin import confirm_admin
from app.modules.identity.dependencies import require_csrf, require_superadmin
from app.modules.identity.models import UserAccount
from app.modules.lacoste.routing_config import SettingsUpdate, read_settings, save_settings
from app.modules.lacoste.service import lock_workspace

router = APIRouter(prefix="/routing/settings", tags=["operation routing"], dependencies=[Depends(require_superadmin)])


@router.get("")
def get_settings(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return read_settings(db)


@router.put("", dependencies=[Depends(require_csrf)])
def update_settings(payload: SettingsUpdate, response: Response, actor: UserAccount = Depends(require_superadmin),
                    db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    confirm_admin(db, actor)
    lock_workspace(db)
    return save_settings(db, payload)
