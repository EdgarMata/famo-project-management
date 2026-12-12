"""CSRF protection combining Origin/Referer checks and Double-Submit CSRF tokens."""

import logging
import secrets
from urllib.parse import urlparse

from fastapi import Request, Response, status

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger("app.auth")

CSRF_HEADER_NAME = "X-CSRF-Token"
_CSRF_TOKEN_BYTES = 32  # 256-bit URL-safe token


def generate_csrf_token() -> str:
    """Generate a cryptographically random URL-safe CSRF token."""
    return secrets.token_urlsafe(_CSRF_TOKEN_BYTES)


def set_csrf_cookie(response: Response, *, token: str, settings: Settings) -> None:
    """Attach the readable CSRF cookie used for same-origin double-submit validation."""
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=token,
        max_age=settings.session_ttl_minutes * 60,
        path=settings.auth_cookie_path,
        secure=settings.is_auth_cookie_secure,
        httponly=False,  # Must be readable by the same-origin SPA to echo in X-CSRF-Token.
        samesite=settings.auth_cookie_samesite,
    )


def _extract_origin(url_or_origin: str) -> str | None:
    parsed = urlparse(url_or_origin.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def _allowed_origins_for_request(request: Request, settings: Settings) -> set[str]:
    allowed = {origin.lower().rstrip("/") for origin in settings.trusted_origins}

    # Exact same-origin derived from the incoming request URL is always allowed.
    request_origin = _extract_origin(str(request.url))
    if request_origin is not None:
        allowed.add(request_origin)

    return allowed


def validate_csrf_request(request: Request, settings: Settings) -> None:
    """Enforce defense-in-depth CSRF protection on state-changing requests.

    1. Validates Origin header (or Referer when Origin is absent) against trusted origins.
    2. Validates Double-Submit CSRF cookie (`famo_csrf`) == `X-CSRF-Token` header in constant time.
    """
    correlation_id = getattr(request.state, "correlation_id", None)
    allowed_origins = _allowed_origins_for_request(request, settings)

    origin_header = request.headers.get("Origin")
    referer_header = request.headers.get("Referer")

    if origin_header is not None:
        normalized_origin = _extract_origin(origin_header)
        if normalized_origin is None or normalized_origin not in allowed_origins:
            logger.warning(
                "Pedido rejeitado por origem CSRF inválida",
                extra={
                    "event": "auth.csrf.rejected",
                    "reason": "invalid_origin",
                    "path": request.url.path,
                    "correlation_id": correlation_id,
                },
            )
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="csrf_failed",
                message="Validação de segurança CSRF falhou.",
            )
    elif referer_header is not None:
        normalized_referer = _extract_origin(referer_header)
        if normalized_referer is None or normalized_referer not in allowed_origins:
            logger.warning(
                "Pedido rejeitado por referer CSRF inválido",
                extra={
                    "event": "auth.csrf.rejected",
                    "reason": "invalid_referer",
                    "path": request.url.path,
                    "correlation_id": correlation_id,
                },
            )
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="csrf_failed",
                message="Validação de segurança CSRF falhou.",
            )

    cookie_token = request.cookies.get(settings.csrf_cookie_name)
    header_token = request.headers.get(CSRF_HEADER_NAME)

    if (
        not cookie_token
        or not header_token
        or len(cookie_token) < 32
        or len(header_token) < 32
        or not secrets.compare_digest(cookie_token, header_token)
    ):
        logger.warning(
            "Pedido rejeitado por token CSRF ausente ou divergente",
            extra={
                "event": "auth.csrf.rejected",
                "reason": "invalid_csrf_token",
                "path": request.url.path,
                "correlation_id": correlation_id,
            },
        )
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="csrf_failed",
            message="Validação de segurança CSRF falhou.",
        )
