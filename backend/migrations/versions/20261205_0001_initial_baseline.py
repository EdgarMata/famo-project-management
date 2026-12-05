"""Initial schema baseline without business tables (FAM-011C).

Revision ID: 20261205_0001
Revises:
Create Date: 2026-12-05 11:45:00+00:00
"""

from collections.abc import Sequence

# revision identifiers, used by Alembic.
revision: str = "20261205_0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Establish baseline Alembic version tracking without artificial business tables."""
    pass


def downgrade() -> None:
    """Revert baseline revision cleanly on disposable test databases."""
    pass
