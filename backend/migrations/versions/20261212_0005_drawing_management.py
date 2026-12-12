"""Support manual drawing uploads and name-based component links."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_0005"
down_revision = "20261212_0004"
branch_labels = None
depends_on = None

_component_check = "ck_catalog_document_kind_matches_component"
_media_check = "ck_catalog_document_media_type_known"


def upgrade() -> None:
    op.add_column("catalog_blob", sa.Column("original_name", sa.String(255), nullable=True))
    op.add_column("catalog_blob", sa.Column("size_bytes", sa.Integer(), nullable=True))
    op.add_column(
        "catalog_document",
        sa.Column("match_component_name", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.drop_constraint(op.f(_component_check), "catalog_document", type_="check")
    op.create_check_constraint(
        op.f(_component_check), "catalog_document",
        "(kind IN ('thumbnail', 'general') AND component_id IS NULL AND NOT match_component_name) "
        "OR (kind = 'component' AND (component_id IS NOT NULL OR match_component_name))",
    )
    op.drop_constraint(op.f(_media_check), "catalog_document", type_="check")
    op.create_check_constraint(
        op.f(_media_check), "catalog_document",
        "media_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf')",
    )


def downgrade() -> None:
    op.drop_constraint(op.f(_media_check), "catalog_document", type_="check")
    op.create_check_constraint(
        op.f(_media_check), "catalog_document",
        "media_type IN ('image/png', 'application/pdf')",
    )
    op.drop_constraint(op.f(_component_check), "catalog_document", type_="check")
    op.create_check_constraint(
        op.f(_component_check), "catalog_document",
        "(kind IN ('thumbnail', 'general') AND component_id IS NULL) "
        "OR (kind = 'component' AND component_id IS NOT NULL)",
    )
    op.drop_column("catalog_document", "match_component_name")
    op.drop_column("catalog_blob", "size_bytes")
    op.drop_column("catalog_blob", "original_name")
