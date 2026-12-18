"""Transactional domain services for user accounts and server-side auth sessions."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.modules.identity.models import AuthSession, UserAccount
from app.modules.identity.password import PasswordService
from app.modules.identity.security import (
    digest_opaque_token,
    generate_opaque_token,
    normalize_username,
    normalize_username_for_lookup,
    validate_display_name,
)


class DuplicateUsernameError(ValueError):
    """Raised when attempting to create a user account with an existing username."""


def _utc_now(now: datetime | None = None) -> datetime:
    if now is None:
        return datetime.now(UTC)
    if now.tzinfo is None:
        return now.replace(tzinfo=UTC)
    return now.astimezone(UTC)


def create_user(
    db: Session,
    *,
    username: str,
    display_name: str,
    password: str,
    password_service: PasswordService,
    active: bool = True,
    is_superadmin: bool = False,
) -> UserAccount:
    """Create a new local user account with normalized username and Argon2id password hash.

    Callers own the surrounding commit/rollback transaction boundary.
    """
    normalized_username = normalize_username(username)
    cleaned_display_name = validate_display_name(display_name)
    password_hash = password_service.hash_password(password, username=normalized_username)

    existing = db.execute(
        select(UserAccount.id).where(UserAccount.username == normalized_username)
    ).scalar_one_or_none()
    if existing is not None:
        raise DuplicateUsernameError(
            f"O nome de utilizador '{normalized_username}' já se encontra registado."
        )

    user = UserAccount(
        username=normalized_username,
        display_name=cleaned_display_name,
        password_hash=password_hash,
        active=active,
        is_superadmin=is_superadmin,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        raise DuplicateUsernameError(
            f"O nome de utilizador '{normalized_username}' já se encontra registado."
        ) from exc
    db.refresh(user)
    return user


def authenticate_user(
    db: Session,
    *,
    raw_username: str,
    candidate_password: str,
    password_service: PasswordService,
    now: datetime | None = None,
) -> tuple[UserAccount | None, str]:
    """Validate credentials with constant-cost timing mitigation and transparent Argon2id rehash."""
    lookup_username = normalize_username_for_lookup(raw_username)
    user = db.execute(
        select(UserAccount)
        .where(or_(UserAccount.username == lookup_username, UserAccount.email == lookup_username))
        .with_for_update()
    ).scalar_one_or_none()

    if user is None:
        password_service.verify_dummy_password()
        return None, "user_not_found"

    if not password_service.verify_password(user.password_hash, candidate_password):
        return None, "invalid_password"

    if not user.active:
        return None, "inactive_user"

    if password_service.needs_rehash(user.password_hash):
        user.password_hash = password_service.hash_password(
            candidate_password,
            username=user.username,
        )

    user.last_login_at = _utc_now(now)
    db.flush()
    return user, "ok"


def create_auth_session(
    db: Session,
    *,
    user: UserAccount,
    settings: Settings,
    now: datetime | None = None,
) -> tuple[AuthSession, str]:
    """Persist a new revocable server-side session storing only the SHA-256 token digest."""
    current_time = _utc_now(now)
    raw_token = generate_opaque_token()
    token_digest = digest_opaque_token(raw_token)
    expires_at = current_time + timedelta(minutes=settings.session_ttl_minutes)

    auth_session = AuthSession(
        user_id=user.id,
        token_digest=token_digest,
        created_at=current_time,
        expires_at=expires_at,
        last_seen_at=current_time,
        revoked_at=None,
    )
    db.add(auth_session)
    db.flush()
    return auth_session, raw_token


def resolve_active_session(
    db: Session,
    *,
    raw_token: str,
    settings: Settings,
    now: datetime | None = None,
) -> tuple[AuthSession | None, str | None]:
    """Validate an opaque session token against DB state, expiration, idle timeout, and user active flag."""
    if not raw_token or len(raw_token) < 32:
        return None, "unknown"

    token_digest = digest_opaque_token(raw_token)
    auth_session = db.execute(
        select(AuthSession)
        .options(joinedload(AuthSession.user))
        .where(AuthSession.token_digest == token_digest)
    ).scalar_one_or_none()

    if auth_session is None:
        return None, "unknown"

    if auth_session.revoked_at is not None:
        return None, "revoked"

    current_time = _utc_now(now)

    if current_time >= auth_session.expires_at:
        return None, "expired"

    idle_deadline = auth_session.last_seen_at + timedelta(
        minutes=settings.session_idle_timeout_minutes
    )
    if current_time >= idle_deadline:
        return None, "idle_expired"

    if not auth_session.user.active:
        return None, "inactive_user"

    touch_delta = (current_time - auth_session.last_seen_at).total_seconds()
    if touch_delta >= settings.session_touch_interval_seconds:
        auth_session.last_seen_at = current_time
        db.commit()

    return auth_session, None


def revoke_session_by_token(
    db: Session,
    *,
    raw_token: str,
    now: datetime | None = None,
) -> AuthSession | None:
    """Revoke a session identified by its raw opaque token if still active."""
    if not raw_token or len(raw_token) < 32:
        return None

    token_digest = digest_opaque_token(raw_token)
    auth_session = db.execute(
        select(AuthSession).where(AuthSession.token_digest == token_digest)
    ).scalar_one_or_none()

    if auth_session is None:
        return None

    if auth_session.revoked_at is None:
        auth_session.revoked_at = _utc_now(now)
        db.flush()
    return auth_session


def revoke_user_sessions(
    db: Session,
    *,
    user_id: UUID,
    now: datetime | None = None,
) -> int:
    """Revoke all active sessions belonging to a given user account."""
    current_time = _utc_now(now)
    result = db.execute(
        update(AuthSession)
        .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=current_time)
    )
    db.flush()
    return int(result.rowcount or 0)
