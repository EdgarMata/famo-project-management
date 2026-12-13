"""Persist pilot access grants, scope and audit.

Revision ID: 20261213_0008
Revises: 20261213_0007
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261213_0008"
down_revision = "20261213_0007"
branch_labels = None
depends_on = None

# Frozen initial matrix for this revision.
INITIAL = {
    "access.manage": ("superadmin",), "data.backup": ("superadmin",),
    "work.read": ("superadmin", "technical", "production", "operator"),
    "drawings.read": ("superadmin", "technical", "production", "operator"),
    "technical.edit": ("superadmin", "technical"), "revision.validate": ("technical",),
    "work.release": ("technical",), "work.organize": ("production",),
    "cut.export": ("superadmin", "production"), "marks.record": ("superadmin", "operator"),
    "marks.flag": ("operator",), "marks.correct": ("production",), "block.report": ("operator",),
    "block.validate": ("technical",), "block.resume": ("production",),
}


def upgrade() -> None:
    op.create_table(
        "pilot_role_assignment",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("role", sa.String(16), primary_key=True),
        sa.Column("project", sa.String(500), primary_key=True),
        sa.Column("pole", sa.String(64), primary_key=True),
        sa.Column("sector", sa.String(32), primary_key=True),
        sa.CheckConstraint(
            "(role = 'technical' AND project <> '' AND pole = '' AND sector = '') OR "
            "(role = 'production' AND project = '' AND pole <> '') OR "
            "(role = 'operator' AND project = '' AND ((pole = '' AND sector = '') OR (pole <> '' AND sector <> '')))",
            name="valid_scope",
        ),
    )
    op.execute(
        "INSERT INTO pilot_role_assignment (user_id, role, project, pole, sector) "
        "SELECT id, 'operator', '', '', '' FROM user_account WHERE NOT is_superadmin"
    )
    op.create_table(
        "pilot_project_pole",
        sa.Column("project", sa.String(500), primary_key=True),
        sa.Column("pole", sa.String(64), nullable=False),
    )
    permissions = op.create_table(
        "pilot_role_permission",
        sa.Column("role", sa.String(16), primary_key=True),
        sa.Column("action", sa.String(40), primary_key=True),
        sa.Column("allowed", sa.Boolean(), nullable=False),
    )
    op.bulk_insert(permissions, [
        {"role": role, "action": action, "allowed": role in granted}
        for action, granted in INITIAL.items()
        for role in ("superadmin", "technical", "production", "operator")
    ])
    op.create_table(
        "pilot_permission_change",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("allowed", sa.Boolean(), nullable=False),
        sa.Column("changed_by", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("changed_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "pilot_mark_event",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("mark_id", sa.String(500), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("action", sa.String(16), nullable=False),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("previous", JSONB(), nullable=False),
        sa.Column("result", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_pilot_mark_event_mark_id", "pilot_mark_event", ["mark_id"])


def downgrade() -> None:
    op.drop_table("pilot_mark_event")
    op.drop_table("pilot_permission_change")
    op.drop_table("pilot_role_permission")
    op.drop_table("pilot_project_pole")
    op.drop_table("pilot_role_assignment")
