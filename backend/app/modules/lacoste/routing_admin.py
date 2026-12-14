"""Operational settings for poles, operations, templates and rules."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.db.session import get_db_session
from app.modules.identity.dependencies import require_csrf, require_routing_manager
from app.modules.lacoste.routing_config import SettingsUpdate, read_settings, save_settings
from app.modules.lacoste.service import lock_workspace

router = APIRouter(prefix="/routing/settings", tags=["operation routing"], dependencies=[Depends(require_routing_manager)])


@router.get("")
def get_settings(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return read_settings(db)


@router.put("", dependencies=[Depends(require_csrf)])
def update_settings(payload: SettingsUpdate, response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    lock_workspace(db)
    return save_settings(db, payload)
