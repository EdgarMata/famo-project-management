"""Expand the permission matrix to 9 roles and full operational actions.

Revision ID: 20261219_0016
Revises: 20261218_0015
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert as pg_insert

revision = "20261219_0016"
down_revision = "20261218_0015"
branch_labels = None
depends_on = None

ROLES = (
    "superadmin",
    "admin",
    "manager",
    "technical",
    "production",
    "operator",
    "logistics",
    "installation",
    "viewer",
)

# Frozen default grants for the 9-role operational matrix (A1-G7).
MATRIX_DEFAULTS: dict[str, tuple[str, ...]] = {
    # A. Projetos e Zonas
    "work.read": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation", "viewer"),
    "projects.edit": ("superadmin", "admin", "manager", "technical"),
    "projects.delete": ("superadmin", "admin"),
    "projects.state": ("superadmin", "admin", "manager", "technical", "production"),
    "projects.zones": ("superadmin", "admin", "manager", "technical"),
    "projects.items": ("superadmin", "admin", "manager", "technical"),
    "projects.close": ("superadmin", "admin", "manager"),
    # B. Biblioteca de artigos e Engenharia
    "library.read": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation", "viewer"),
    "technical.edit": ("superadmin", "admin", "technical"),
    "library.import": ("superadmin", "admin", "technical"),
    "library.bom": ("superadmin", "admin", "technical"),
    "drawings.manage": ("superadmin", "admin", "technical"),
    "drawings.read": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation", "viewer"),
    "revision.validate": ("superadmin", "admin", "technical"),
    "work.release": ("superadmin", "admin", "technical"),
    # C. Produção e Corte
    "production.read": ("superadmin", "admin", "manager", "technical", "production", "logistics", "viewer"),
    "cut.export": ("superadmin", "admin", "technical", "production"),
    "cnc.search": ("superadmin", "admin", "technical", "production"),
    "operation_pole.assign": ("superadmin", "admin", "production"),
    "work.organize": ("superadmin", "admin", "manager", "production"),
    # D. Fabrico, Picagens e Envios Polo 1
    "fabrico.read": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "viewer"),
    "marks.record": ("superadmin", "admin", "production", "operator"),
    "marks.record_all": ("superadmin", "admin", "production"),
    "marks.flag": ("superadmin", "admin", "production", "operator"),
    "marks.correct": ("superadmin", "admin", "production"),
    "shipments.record": ("superadmin", "admin", "production", "logistics"),
    "shipments.annul": ("superadmin", "admin", "production", "logistics"),
    # E. Ocorrências, Tarefas e Retrabalho
    "block.report": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation"),
    "tasks.submit": ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation"),
    "block.validate": ("superadmin", "admin", "manager", "technical", "production"),
    "block.resume": ("superadmin", "admin", "production"),
    # F. Logística e Instalação
    "logistics.manage": ("superadmin", "admin", "production", "logistics"),
    "installation.record": ("superadmin", "admin", "installation"),
    # G. Definições e Administração
    "customers.manage": ("superadmin", "admin", "manager"),
    "project_types.manage": ("superadmin", "admin"),
    "routing.manage": ("superadmin", "admin", "technical"),
    "access.manage": ("superadmin",),
    "permissions.manage": ("superadmin",),
    "audit.read": ("superadmin", "admin"),
    "data.backup": ("superadmin",),
}

# Existing (role, action) cells whose default expanded in this revision.
UPGRADED_DEFAULTS = (
    ("production", "marks.record", True),
    ("production", "marks.flag", True),
    ("technical", "cut.export", True),
    ("technical", "block.report", True),
    ("production", "block.report", True),
    ("production", "block.validate", True),
)


def upgrade() -> None:
    conn = op.get_bind()
    op.drop_constraint("valid_scope", "pilot_role_assignment", type_="check")
    # Remove per-project scoping: merge any legacy project-scoped rows into unscoped role rows.
    conn.execute(sa.text("""
        DELETE FROM pilot_role_assignment a
        USING pilot_role_assignment b
        WHERE a.user_id = b.user_id
          AND a.role = b.role
          AND a.pole = b.pole
          AND a.sector = b.sector
          AND a.project <> ''
          AND (b.project = '' OR a.project > b.project)
    """))
    conn.execute(sa.text("UPDATE pilot_role_assignment SET project = '' WHERE project <> ''"))
    op.create_check_constraint(
        "valid_scope",
        "pilot_role_assignment",
        "(role IN ('manager', 'technical', 'installation', 'viewer') AND project = '' AND pole = '' AND sector = '') OR "
        "(role = 'production' AND project = '' AND (pole <> '' OR sector = '')) OR "
        "(role = 'logistics' AND project = '' AND sector = '') OR "
        "(role = 'operator' AND project = '' AND ((pole = '' AND sector = '') OR (pole <> '' AND sector <> '')))",
    )

    permissions = sa.table(
        "pilot_role_permission",
        sa.column("role", sa.String(16)),
        sa.column("action", sa.String(40)),
        sa.column("allowed", sa.Boolean()),
    )
    rows = [
        {"role": role, "action": action, "allowed": role in granted}
        for action, granted in MATRIX_DEFAULTS.items()
        for role in ROLES
    ]
    stmt = pg_insert(permissions).values(rows).on_conflict_do_nothing(index_elements=["role", "action"])
    conn.execute(stmt)

    for role, action, allowed in UPGRADED_DEFAULTS:
        conn.execute(
            permissions.update()
            .where(sa.and_(permissions.c.role == role, permissions.c.action == action))
            .values(allowed=allowed)
        )


def downgrade() -> None:
    op.drop_constraint("valid_scope", "pilot_role_assignment", type_="check")
    op.create_check_constraint(
        "valid_scope",
        "pilot_role_assignment",
        "(role = 'technical' AND project <> '' AND pole = '' AND sector = '') OR "
        "(role = 'production' AND project = '' AND pole <> '') OR "
        "(role = 'operator' AND project = '' AND ((pole = '' AND sector = '') OR (pole <> '' AND sector <> '')))",
    )
