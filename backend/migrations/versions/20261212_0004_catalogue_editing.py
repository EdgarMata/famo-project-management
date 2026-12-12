"""Scope document and component IDs to articles; register shared document files."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_0004"
down_revision = "20261212_0003"
branch_labels = None
depends_on = None

_component_fk = "fk_catalog_document_article_id_component_id_catalog_component"


def _add_component_fk() -> None:
    op.create_foreign_key(
        _component_fk, "catalog_document", "catalog_component",
        ["article_id", "component_id"], ["article_id", "id"], ondelete="CASCADE",
    )


def upgrade() -> None:
    op.add_column(
        "catalog_article",
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.alter_column("catalog_article", "list_date", existing_type=sa.Date(), nullable=True)

    op.create_table("catalog_blob", sa.Column("id", sa.Uuid(), primary_key=True))
    op.execute("INSERT INTO catalog_blob (id) SELECT id FROM catalog_document")
    op.create_foreign_key(
        "fk_catalog_document_id_catalog_blob", "catalog_document", "catalog_blob", ["id"], ["id"],
    )

    op.drop_constraint(_component_fk, "catalog_document", type_="foreignkey")
    op.drop_constraint("pk_catalog_component", "catalog_component", type_="primary")
    op.drop_constraint("uq_catalog_component_article_id_id", "catalog_component", type_="unique")
    op.create_primary_key("pk_catalog_component", "catalog_component", ["article_id", "id"])
    _add_component_fk()

    op.drop_constraint("pk_catalog_document", "catalog_document", type_="primary")
    op.create_primary_key("pk_catalog_document", "catalog_document", ["article_id", "id"])
    op.create_index("ix_catalog_document_id", "catalog_document", ["id"])


def downgrade() -> None:
    # The former schema cannot represent shared IDs or draft articles with an empty list date.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT id FROM catalog_document GROUP BY id HAVING count(*) > 1)
               OR EXISTS (SELECT id FROM catalog_component GROUP BY id HAVING count(*) > 1)
               OR EXISTS (SELECT 1 FROM catalog_article WHERE list_date IS NULL) THEN
                RAISE EXCEPTION 'A revisão anterior não suporta os artigos de ensaio atuais.';
            END IF;
        END $$;
    """)

    op.drop_index("ix_catalog_document_id", table_name="catalog_document")
    op.drop_constraint("pk_catalog_document", "catalog_document", type_="primary")
    op.create_primary_key("pk_catalog_document", "catalog_document", ["id"])
    op.drop_constraint("fk_catalog_document_id_catalog_blob", "catalog_document", type_="foreignkey")
    op.drop_table("catalog_blob")

    op.drop_constraint(_component_fk, "catalog_document", type_="foreignkey")
    op.drop_constraint("pk_catalog_component", "catalog_component", type_="primary")
    op.create_primary_key("pk_catalog_component", "catalog_component", ["id"])
    op.create_unique_constraint("uq_catalog_component_article_id_id", "catalog_component", ["article_id", "id"])
    _add_component_fk()

    op.alter_column("catalog_article", "list_date", existing_type=sa.Date(), nullable=False)
    op.drop_column("catalog_article", "created_at")
