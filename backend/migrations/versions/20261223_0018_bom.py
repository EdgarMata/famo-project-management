"""FAM-022 — ordered BOM occurrences, independent of legacy cutting rows."""

import sqlalchemy as sa
from alembic import op

revision = "20261223_0018"
down_revision = "20261222_0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("catalog_article_revision", sa.Column("bom_version", sa.Integer, nullable=False, server_default="0"))
    op.create_table(
        "catalog_bom_line",
        sa.Column("revision_id", sa.UUID, sa.ForeignKey("catalog_article_revision.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("id", sa.UUID, primary_key=True),
        sa.Column("position", sa.Integer, nullable=False),
        sa.Column("parent_id", sa.UUID),
        sa.Column("child_revision_id", sa.UUID, sa.ForeignKey("catalog_article_revision.id")),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("reference", sa.String(80), nullable=False),
        sa.Column("material", sa.String(140), nullable=False),
        sa.Column("finish", sa.String(140), nullable=False),
        sa.Column("quantity", sa.Integer, nullable=False),
        *(sa.Column(f"{stage}_{axis}", sa.Integer) for stage in ("raw", "cut")
          for axis in ("length", "width", "thickness")),
        sa.ForeignKeyConstraint(["revision_id", "parent_id"], ["catalog_bom_line.revision_id", "catalog_bom_line.id"],
                                deferrable=True, initially="DEFERRED"),
        sa.UniqueConstraint("revision_id", "position"),
        sa.CheckConstraint("quantity > 0", name="quantity_positive"),
        sa.CheckConstraint("kind IN ('assembly', 'part', 'hardware')", name="kind_known"),
        sa.CheckConstraint("id <> parent_id AND revision_id <> child_revision_id", name="no_self_link"),
    )


def downgrade() -> None:
    op.drop_table("catalog_bom_line")
    op.drop_column("catalog_article_revision", "bom_version")
