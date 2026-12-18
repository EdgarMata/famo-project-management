"""Add the configurable customer catalogue."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261218_0015"
down_revision = "20261218_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    table = op.create_table(
        "customer_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("customers", JSONB(), nullable=False),
    )
    op.bulk_insert(table, [{"id": 1, "revision": 1, "customers": []}])


def downgrade() -> None:
    op.drop_table("customer_settings")
