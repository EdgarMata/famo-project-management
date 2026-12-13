"""Persist single-use user invitations."""

from alembic import op
import sqlalchemy as sa

revision = "20261213_0007"
down_revision = "20261212_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_invitation",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("token_digest", sa.String(64), nullable=False, unique=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("accepted_at", sa.DateTime(timezone=True)),
        sa.Column("accepted_user_id", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="RESTRICT")),
        sa.Column("delivery", sa.String(8), nullable=False),
        sa.CheckConstraint("length(token_digest) = 64", name="invite_digest_len"),
        sa.CheckConstraint("delivery IN ('pending', 'sent', 'failed')", name="invite_delivery_known"),
    )


def downgrade() -> None:
    op.drop_table("user_invitation")
