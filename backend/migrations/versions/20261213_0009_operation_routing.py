"""Configure routing and allocate work without rewriting articles or marks."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261213_0009"
down_revision = "20261213_0008"
branch_labels = None
depends_on = None

OPERATIONS = (
    ("corte", "Corte", "COR"), ("folha", "Folha", "FOL"),
    ("esquadrejadora", "Esquadrejadora", "ESQ"), ("orlagem", "Orlagem", "ORL"),
    ("maquinacao", "Maquinação / furação", "MAQ"), ("marcenaria", "Marcenaria", "MAR"),
    ("polimento", "Polimento", "POL"), ("montagem", "Montagem", "MON"), ("embalagem", "Embalagem", "EMB"),
)


def upgrade() -> None:
    table = op.create_table(
        "operation_routing",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("data", JSONB(), nullable=False),
    )
    op.bulk_insert(table, [{"id": 1, "revision": 1, "data": {
        "poles": [{"id": "polo-1", "name": "Polo 1", "active": True}, {"id": "polo-2", "name": "Polo 2", "active": True}],
        "operations": [
            {"id": key, "name": label, "short": short, "active": True,
             "poles": ["polo-1", "polo-2"] if key in {"montagem", "embalagem"} else ["polo-2"]}
            for key, label, short in OPERATIONS
        ],
        "templates": [],
        "rules": {
            "piece": {"melamina": ["corte"], "folha": ["corte", "folha", "esquadrejadora", "marcenaria", "polimento"],
                      "mdf": ["corte", "marcenaria", "polimento"], "ferragem": []},
            "edges": ["orlagem"], "cnc": ["maquinacao"],
            "assembly_single": ["embalagem"], "assembly_multiple": ["montagem", "embalagem"],
        },
    }}])
    op.create_table(
        "operation_pole",
        sa.Column("project", sa.String(500), primary_key=True),
        sa.Column("item", sa.String(500), primary_key=True),
        sa.Column("sector", sa.String(32), primary_key=True),
        sa.Column("pole", sa.String(64), nullable=False),
        sa.Column("assigned_by", sa.Uuid(), sa.ForeignKey("user_account.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("operation_pole")
    op.drop_table("operation_routing")
