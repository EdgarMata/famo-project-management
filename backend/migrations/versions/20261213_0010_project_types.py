"""Add the configurable project type catalogue."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261213_0010"
down_revision = "20261213_0009"
branch_labels = None
depends_on = None

def upgrade() -> None:
    table = op.create_table(
        "project_type_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("types", JSONB(), nullable=False),
    )
    seeds = (
        ("home-living", "Home Living"), ("hotelaria", "Hotelaria"), ("espaco-comercial", "Espaço Comercial"),
        ("escritorio", "Escritório"), ("especial", "Especial"), ("restauracao", "Restauração"),
        ("educacao", "Educação"), ("saude", "Saúde"), ("outros", "Outros"),
    )
    op.bulk_insert(table, [{"id": 1, "revision": 1,
                            "types": [{"id": key, "name": label, "active": True} for key, label in seeds]}])

def downgrade() -> None:
    op.drop_table("project_type_settings")
