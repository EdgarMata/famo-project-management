"""SQLAlchemy models for user accounts and server-side authentication sessions.

Entity and column names follow docs/DATA_MODEL.md §2 and §4:
- `user_account`: local user identity (username, display_name, Argon2id password_hash, active).
- `auth_session`: persistent revocable server-side sessions storing only SHA-256 token_digest.
"""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class UserAccount(Base):
    """Local application user account (`user_account`)."""

    __tablename__ = "user_account"
    __table_args__ = (
        CheckConstraint(
            "username = lower(btrim(username)) AND char_length(username) BETWEEN 3 AND 64",
            name="username_normalized",
        ),
        CheckConstraint(
            "char_length(btrim(display_name)) BETWEEN 1 AND 120",
            name="display_name_not_blank",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    must_change_password: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    created_by: Mapped[UUID | None] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    is_superadmin: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    last_login_at: Mapped[datetime | None] = mapped_column(nullable=True)

    sessions: Mapped[list["AuthSession"]] = relationship(
        back_populates="user",
        passive_deletes=True,
    )


class AuthSession(Base):
    """Server-side opaque authentication session (`auth_session`)."""

    __tablename__ = "auth_session"
    __table_args__ = (
        CheckConstraint("char_length(token_digest) = 64", name="token_digest_len"),
        CheckConstraint("expires_at > created_at", name="expires_after_created"),
        Index("ix_auth_session_user_id", "user_id"),
        Index("ix_auth_session_expires_at", "expires_at"),
        Index("ix_auth_session_user_active", "user_id", "revoked_at", "expires_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("user_account.id", ondelete="RESTRICT"),
        nullable=False,
    )
    token_digest: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        nullable=False,
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(
        nullable=False,
        server_default=func.now(),
    )
    revoked_at: Mapped[datetime | None] = mapped_column(nullable=True)

    user: Mapped[UserAccount] = relationship(back_populates="sessions")


class UserInvitation(Base):
    """Current invitation for a normalized email address."""

    __tablename__ = "user_invitation"
    __table_args__ = (
        CheckConstraint("length(token_digest) = 64", name="invite_digest_len"),
        CheckConstraint("delivery IN ('pending', 'sent', 'failed')", name="invite_delivery_known"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    token_digest: Mapped[str] = mapped_column(String(64), unique=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    delivery: Mapped[str] = mapped_column(String(8))


class AuditEvent(Base):
    """The actor must remain identifiable even after the subject is deleted."""

    __tablename__ = "audit_event"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"), index=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    entity_type: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[UUID]
    action: Mapped[str] = mapped_column(String(32))
    correlation_id: Mapped[str] = mapped_column(String(64))
