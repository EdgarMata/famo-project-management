"""Authentication API routes (/api/v1/auth/*)."""

import logging

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.identity.csrf import generate_csrf_token, set_csrf_cookie
from app.modules.identity.dependencies import (
    get_app_settings,
    get_current_session,
    reject_restricted_session,
    require_csrf,
)
from app.modules.identity.models import AuthSession, UserAccount
from app.modules.identity.permissions import ROLES, Access
from app.modules.identity.password import PasswordPolicyError, PasswordService
from app.modules.identity.rate_limit import LoginRateLimiter
from app.modules.identity.schemas import (
    AuthenticatedUserResponse,
    AuthMeResponse,
    ChangePasswordRequest,
    CsrfTokenResponse,
    LoginRequest,
    LogoutResponse,
    SessionInfoResponse,
)
from app.modules.identity.security import normalize_username_for_lookup
from app.modules.identity.service import (
    authenticate_user,
    create_auth_session,
    revoke_session_by_token,
    revoke_user_sessions,
)

logger = logging.getLogger("app.auth")

router = APIRouter(prefix="/auth", tags=["authentication"])


def _set_no_store_headers(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"


def _set_session_cookie(
    response: Response,
    *,
    raw_token: str,
    settings: Settings,
) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        max_age=settings.session_ttl_minutes * 60,
        path=settings.auth_cookie_path,
        secure=settings.is_auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )


def _clear_session_cookie(response: Response, *, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path=settings.auth_cookie_path,
        secure=settings.is_auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )


def _build_me_response(db: Session, auth_session: AuthSession) -> AuthMeResponse:
    user = auth_session.user
    access = Access(db, user)
    assigned_roles = {scope.role for scope in access.scopes}
    return AuthMeResponse(
        can_write_articles=not user.must_change_password and access.global_action("technical.edit"),
        access_pending=access.awaiting_scope(),
        profile_actions=[] if user.must_change_password else sorted(access.global_actions),
        profile_names=[] if user.must_change_password else [
            name for role, name in ROLES.items() if role in assigned_roles
        ],
        scoped_actions=[] if user.must_change_password else sorted(access.scoped_actions),
        must_change_password=user.must_change_password,
        is_superadmin=user.is_superadmin and not user.must_change_password,
        user=AuthenticatedUserResponse(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            active=user.active,
            last_login_at=user.last_login_at,
        ),
        session=SessionInfoResponse(
            id=auth_session.id,
            created_at=auth_session.created_at,
            expires_at=auth_session.expires_at,
            last_seen_at=auth_session.last_seen_at,
        ),
    )


def _extract_client_ip(request: Request) -> str:
    if request.client is not None and request.client.host:
        return request.client.host
    return "unknown"


@router.get("/csrf", response_model=CsrfTokenResponse)
def get_csrf_token(
    request: Request,
    response: Response,
    settings: Settings = Depends(get_app_settings),
) -> CsrfTokenResponse:
    """Issue (or return existing valid) CSRF token in cookie and JSON for same-origin SPA clients."""
    _set_no_store_headers(response)
    existing = request.cookies.get(settings.csrf_cookie_name)
    token = existing if existing and len(existing) >= 32 else generate_csrf_token()
    set_csrf_cookie(response, token=token, settings=settings)
    return CsrfTokenResponse(csrf_token=token)


@router.post(
    "/login",
    response_model=AuthMeResponse,
    dependencies=[Depends(require_csrf), Depends(reject_restricted_session)],
)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> AuthMeResponse:
    """Authenticate by username/password, rotate session identifier, and set HttpOnly cookie."""
    _set_no_store_headers(response)
    correlation_id = getattr(request.state, "correlation_id", None)
    client_ip = _extract_client_ip(request)
    normalized_username = normalize_username_for_lookup(payload.username)

    rate_limiter: LoginRateLimiter = request.app.state.login_rate_limiter
    retry_after = rate_limiter.check_retry_after(
        client_ip=client_ip,
        username=normalized_username,
    )
    if retry_after is not None:
        logger.warning(
            "Tentativa de login bloqueada por limite de frequência",
            extra={
                "event": "auth.login.rate_limited",
                "client_ip": client_ip,
                "correlation_id": correlation_id,
            },
        )
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="rate_limit_exceeded",
            message="Demasiadas tentativas de autenticação. Tente novamente mais tarde.",
            headers={"Retry-After": str(retry_after)},
        )

    password_service: PasswordService = request.app.state.password_service
    user, reason = authenticate_user(
        db,
        raw_username=payload.username,
        candidate_password=payload.password,
        password_service=password_service,
    )
    if user is None:
        db.rollback()
        rate_limiter.record_failure(
            client_ip=client_ip,
            username=normalized_username,
        )
        logger.warning(
            "Autenticação rejeitada",
            extra={
                "event": "auth.login.failed",
                "reason": reason,
                "client_ip": client_ip,
                "correlation_id": correlation_id,
            },
        )
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="invalid_credentials",
            message="Credenciais inválidas.",
        )

    # Rotate any pre-existing session cookie on login to mitigate session fixation.
    previous_token = request.cookies.get(settings.session_cookie_name)
    if previous_token:
        revoke_session_by_token(db, raw_token=previous_token)

    auth_session, raw_token = create_auth_session(
        db,
        user=user,
        settings=settings,
    )
    db.commit()

    rate_limiter.reset_account_failures(
        client_ip=client_ip,
        username=normalized_username,
    )

    _set_session_cookie(response, raw_token=raw_token, settings=settings)
    # Rotate CSRF token on authentication boundary.
    set_csrf_cookie(response, token=generate_csrf_token(), settings=settings)

    logger.info(
        "Autenticação concluída com sucesso",
        extra={
            "event": "auth.login.succeeded",
            "user_id": str(user.id),
            "session_id": str(auth_session.id),
            "client_ip": client_ip,
            "correlation_id": correlation_id,
        },
    )
    return _build_me_response(db, auth_session)


@router.post("/change-password", response_model=AuthMeResponse, dependencies=[Depends(require_csrf)])
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    auth_session: AuthSession = Depends(get_current_session),
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> AuthMeResponse:
    _set_no_store_headers(response)
    user = db.get(UserAccount, auth_session.user_id, with_for_update=True, populate_existing=True)
    db.refresh(auth_session)
    if user is None or not user.active or auth_session.revoked_at is not None:
        raise AppError(status_code=401, code="unauthorized", message="Sessão inválida.")
    if not user.must_change_password:
        raise AppError(status_code=409, code="password_change_unavailable", message="Esta alteração já não está disponível.")
    if payload.password != payload.password_confirmation:
        raise AppError(status_code=422, code="password_confirmation", message="As palavras-passe não coincidem.")
    password_service: PasswordService = request.app.state.password_service
    if password_service.verify_password(user.password_hash, payload.password):
        raise AppError(status_code=422, code="password_unchanged", message="A nova palavra-passe deve ser diferente da temporária.")
    try:
        new_hash = password_service.hash_password(payload.password, username=user.email or user.username)
    except PasswordPolicyError as exc:
        raise AppError(status_code=422, code="invalid_password", message=str(exc)) from exc
    user.password_hash = new_hash
    user.must_change_password = False
    revoke_user_sessions(db, user_id=user.id)
    new_session, raw_token = create_auth_session(db, user=user, settings=settings)
    db.commit()
    _set_session_cookie(response, raw_token=raw_token, settings=settings)
    set_csrf_cookie(response, token=generate_csrf_token(), settings=settings)
    return _build_me_response(db, new_session)


@router.get("/me", response_model=AuthMeResponse)
def get_me(
    response: Response,
    auth_session: AuthSession = Depends(get_current_session),
    db: Session = Depends(get_db_session),
) -> AuthMeResponse:
    """Return public identity and session metadata for the authenticated user."""
    _set_no_store_headers(response)
    return _build_me_response(db, auth_session)


@router.post(
    "/logout",
    response_model=LogoutResponse,
    dependencies=[Depends(require_csrf)],
)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> LogoutResponse:
    """Revoke the current session (if active) and clear the session cookie predictably."""
    _set_no_store_headers(response)
    correlation_id = getattr(request.state, "correlation_id", None)
    raw_token = request.cookies.get(settings.session_cookie_name)

    revoked_session: AuthSession | None = None
    if raw_token:
        revoked_session = revoke_session_by_token(db, raw_token=raw_token)
        if revoked_session is not None:
            db.commit()

    _clear_session_cookie(response, settings=settings)
    set_csrf_cookie(response, token=generate_csrf_token(), settings=settings)

    logger.info(
        "Sessão terminada",
        extra={
            "event": "auth.logout.succeeded",
            "user_id": str(revoked_session.user_id) if revoked_session is not None else None,
            "session_id": str(revoked_session.id) if revoked_session is not None else None,
            "correlation_id": correlation_id,
        },
    )
    return LogoutResponse(status="logged_out")
