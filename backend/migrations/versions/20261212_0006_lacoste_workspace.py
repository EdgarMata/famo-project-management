"""Keep Lacoste identities and the operational data needed for round trips."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261212_0006"
down_revision = "20261212_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("catalog_article", "catalog_blob"):
        op.add_column(table, sa.Column("lacoste_id", sa.String(500)))
        op.create_unique_constraint(f"uq_{table}_lacoste_id", table, ["lacoste_id"])
    for table in ("catalog_article", "catalog_document"):
        op.add_column(table, sa.Column("lacoste_data", JSONB))
    op.add_column("catalog_blob", sa.Column("lacoste_mime", sa.String(32)))
    op.add_column("catalog_blob", sa.Column("retain_until", sa.DateTime(timezone=True)))
    op.execute("""
        UPDATE catalog_blob AS blob
        SET lacoste_mime = drawing.media_type
        FROM (SELECT DISTINCT ON (id) id, media_type FROM catalog_document ORDER BY id, article_id) AS drawing
        WHERE blob.id = drawing.id
    """)

    op.create_table(
        "lacoste_record",
        sa.Column("collection", sa.String(16), primary_key=True),
        sa.Column("id", sa.String(500), primary_key=True),
        sa.Column("data", JSONB, nullable=False),
        sa.CheckConstraint("collection IN ('lojas', 'picagens', 'envios')", name="collection_known"),
    )


def downgrade() -> None:
    op.drop_table("lacoste_record")
    for field in ("retain_until", "lacoste_mime"):
        op.drop_column("catalog_blob", field)
    for table in ("catalog_article", "catalog_document"):
        op.drop_column(table, "lacoste_data")
    for table in ("catalog_article", "catalog_blob"):
        op.drop_constraint(f"uq_{table}_lacoste_id", table, type_="unique")
        op.drop_column(table, "lacoste_id")
