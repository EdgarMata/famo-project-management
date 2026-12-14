"""Seed the explicit permission for completing one operation in batch."""

from alembic import op
import sqlalchemy as sa

revision = "20261214_0011"
down_revision = "20261213_0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    table = sa.table("pilot_role_permission", sa.column("role", sa.String),
                     sa.column("action", sa.String), sa.column("allowed", sa.Boolean))
    op.bulk_insert(table, [
        {"role": role, "action": "marks.record_all", "allowed": role in {"superadmin", "production"}}
        for role in ("superadmin", "technical", "production", "operator")
    ])


def downgrade() -> None:
    op.execute("DELETE FROM pilot_role_permission WHERE action = 'marks.record_all'")
