"""Reusable FastAPI dependencies for CSRF validation and authenticated user/session resolution."""

import logging

from fastapi import Depends, Request, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.identity.csrf import validate_csrf_request
from app.modules.identity.models import AuthSession, UserAccount
from app.modules.identity.permissions import (
    MANAGE_CUSTOMERS, MANAGE_PROJECT_TYPES, MANAGE_ROUTING, Access, forbidden,
)
from app.modules.identity.service import resolve_active_session

logger = logging.getLogger("app.auth")


def get_app_settings(request: Request) -> Settings:
    """Retrieve the active Settings instance attached to the FastAPI application."""
    return request.app.state.settings


def require_csrf(
    request: Request,
    settings: Settings = Depends(get_app_settings),
) -> None:
    """Dependency enforcing Origin/Referer + Double-Submit CSRF protection on state-changing routes."""
    validate_csrf_request(request, settings)


def get_current_session(
    request: Request,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> AuthSession:
    """Resolve and validate the active server-side session from the HttpOnly session cookie."""
    correlation_id = getattr(request.state, "correlation_id", None)
    raw_token = request.cookies.get(settings.session_cookie_name)

    if not raw_token:
        logger.info(
            "Acesso sem cookie de sessão válido",
            extra={
                "event": "auth.session.rejected",
                "reason": "missing",
                "path": request.url.path,
                "correlation_id": correlation_id,
            },
        )
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Autenticação obrigatória ou sessão inválida.",
        )

    auth_session, reason = resolve_active_session(
        db,
        raw_token=raw_token,
        settings=settings,
    )
    if auth_session is None:
        logger.info(
            "Sessão rejeitada",
            extra={
                "event": "auth.session.rejected",
                "reason": reason or "invalid",
                "path": request.url.path,
                "correlation_id": correlation_id,
            },
        )
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Autenticação obrigatória ou sessão inválida.",
        )

    return auth_session


def get_current_user(
    auth_session: AuthSession = Depends(get_current_session),
) -> UserAccount:
    """Reusable dependency returning the authenticated active UserAccount for protected endpoints."""
    if auth_session.user.must_change_password:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="password_change_required",
            message="É necessário definir uma nova palavra-passe.",
        )
    return auth_session.user


def reject_restricted_session(
    request: Request,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> None:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        auth_session, _ = resolve_active_session(db, raw_token=raw_token, settings=settings)
        if auth_session is not None and auth_session.user.must_change_password:
            raise AppError(
                status_code=403, code="password_change_required",
                message="É necessário definir uma nova palavra-passe.",
            )


def require_superadmin(user: UserAccount = Depends(get_current_user)) -> UserAccount:
    """Restrict administrative operations to the explicit application role."""
    if not user.is_superadmin:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="forbidden",
            message="É necessária permissão de administrador.",
        )
    return user


def get_access(
    request: Request,
    user: UserAccount = Depends(get_current_user),
    db: Session = Depends(get_db_session),
) -> Access:
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        db.execute(text("SELECT pg_advisory_xact_lock_shared(16001206)"))
        db.refresh(user)
        if not user.active:
            raise forbidden()
    return Access(db, user)


def require_routing_manager(access: Access = Depends(get_access)) -> None:
    if not access.global_action(MANAGE_ROUTING):
        raise forbidden()


def require_customer_manager(access: Access = Depends(get_access)) -> None:
    if not access.global_action(MANAGE_CUSTOMERS):
        raise forbidden()


def require_project_type_manager(access: Access = Depends(get_access)) -> None:
    if not access.global_action(MANAGE_PROJECT_TYPES):
        raise forbidden()
