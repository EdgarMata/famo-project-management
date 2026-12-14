"""Store global operational Admin assignments independently of scoped roles."""

from alembic import op
import sqlalchemy as sa

revision = "20261214_0012"
down_revision = "20261214_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pilot_operational_admin",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="CASCADE"), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table("pilot_operational_admin")
