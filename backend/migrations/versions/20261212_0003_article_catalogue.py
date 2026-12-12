"""Add catalogue relations and a least-privilege default for existing accounts."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_0003"
down_revision = "20261205_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user_account", sa.Column("is_superadmin", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.create_table(
        "catalog_article",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("reference", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("category", sa.String(100), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("dimensions", sa.String(120), nullable=False),
        sa.Column("furniture_quantity", sa.Integer(), nullable=False),
        sa.Column("list_date", sa.Date(), nullable=False),
        sa.Column("revision", sa.String(32), nullable=False),
        sa.Column("updated_on", sa.Date(), nullable=False),
        sa.Column("assembly_steps", sa.JSON(), nullable=False),
        sa.CheckConstraint("furniture_quantity > 0", name="quantity_positive"),
    )
    op.create_table(
        "catalog_material",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(140), nullable=False, unique=True),
        sa.Column("cut_group", sa.String(180), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
    )
    op.create_table(
        "catalog_component",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("article_id", sa.Uuid(), sa.ForeignKey("catalog_article.id", ondelete="CASCADE"), nullable=False),
        sa.Column("material_id", sa.Uuid(), sa.ForeignKey("catalog_material.id"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(80), nullable=False),
        sa.Column("notes", sa.String(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("final_length", sa.Integer(), nullable=False),
        sa.Column("final_width", sa.Integer(), nullable=False),
        sa.Column("final_thickness", sa.Integer(), nullable=False),
        sa.Column("cut_length", sa.Integer(), nullable=False),
        sa.Column("cut_width", sa.Integer(), nullable=False),
        sa.Column("cut_thickness", sa.Integer(), nullable=False),
        sa.Column("cnc_program", sa.String(100), nullable=False),
        sa.Column("cnc_module", sa.String(32), nullable=False),
        sa.Column("cnc", sa.Boolean(), nullable=False),
        sa.Column("edge_c1", sa.String(32), nullable=False),
        sa.Column("edge_c2", sa.String(32), nullable=False),
        sa.Column("edge_l1", sa.String(32), nullable=False),
        sa.Column("edge_l2", sa.String(32), nullable=False),
        sa.Column("grain", sa.String(32), nullable=False),
        sa.Column("steps", sa.JSON(), nullable=False),
        sa.UniqueConstraint("article_id", "id"),
        sa.UniqueConstraint("article_id", "position"),
        sa.CheckConstraint("quantity > 0", name="quantity_positive"),
        sa.CheckConstraint(
            "least(final_length, final_width, final_thickness, cut_length, cut_width, cut_thickness) > 0",
            name="dimensions_positive",
        ),
    )
    op.create_index("ix_catalog_component_material_id", "catalog_component", ["material_id"])
    op.create_table(
        "catalog_document",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("article_id", sa.Uuid(), sa.ForeignKey("catalog_article.id", ondelete="CASCADE"), nullable=False),
        sa.Column("component_id", sa.Uuid()),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("media_type", sa.String(32), nullable=False),
        sa.ForeignKeyConstraint(
            ["article_id", "component_id"],
            ["catalog_component.article_id", "catalog_component.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("article_id", "position"),
        sa.CheckConstraint(
            "(kind IN ('thumbnail', 'general') AND component_id IS NULL) "
            "OR (kind = 'component' AND component_id IS NOT NULL)",
            name="kind_matches_component",
        ),
        sa.CheckConstraint("media_type IN ('image/png', 'application/pdf')", name="media_type_known"),
    )


def downgrade() -> None:
    op.drop_table("catalog_document")
    op.drop_table("catalog_component")
    op.drop_table("catalog_material")
    op.drop_table("catalog_article")
    op.drop_column("user_account", "is_superadmin")
