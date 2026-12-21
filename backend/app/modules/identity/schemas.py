"""Pydantic request/response DTOs for authentication endpoints (public fields only)."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    """Credentials submitted to POST /api/v1/auth/login."""

    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class AuthenticatedUserResponse(BaseModel):
    """Public identity information for an authenticated user (never includes password_hash)."""

    id: UUID
    username: str
    display_name: str
    active: bool
    last_login_at: datetime | None = None


class SessionInfoResponse(BaseModel):
    """Non-sensitive metadata of the active server-side session (never includes token/digest)."""

    id: UUID
    created_at: datetime
    expires_at: datetime
    last_seen_at: datetime


class AuthMeResponse(BaseModel):
    """Authenticated user and session metadata returned by /auth/login and /auth/me."""

    can_write_articles: bool
    is_superadmin: bool
    access_pending: bool
    profile_actions: list[str]
    profile_names: list[str]
    scoped_actions: list[str] = Field(default_factory=list)
    must_change_password: bool
    user: AuthenticatedUserResponse
    session: SessionInfoResponse


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=1024)
    password_confirmation: str = Field(min_length=1, max_length=1024)


class LogoutResponse(BaseModel):
    """Confirmation payload returned by POST /api/v1/auth/logout."""

    status: str = "logged_out"


class CsrfTokenResponse(BaseModel):
    """CSRF token payload returned by GET /api/v1/auth/csrf for same-origin SPA bootstrap."""

    csrf_token: str
