"""Introduce scoped article identities and immutable revision snapshots.

Revision ID: 20261222_0017
Revises: 20261219_0016
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

revision = "20261222_0017"
down_revision = "20261219_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("catalog_article", sa.Column("project_id", sa.String(500), nullable=True))
    op.drop_constraint("uq_catalog_article_reference", "catalog_article", type_="unique")
    op.create_index("uq_catalog_article_global_reference", "catalog_article", ["reference"],
                    unique=True, postgresql_where=sa.text("project_id IS NULL"))
    op.create_index("uq_catalog_article_project_reference", "catalog_article", ["project_id", "reference"],
                    unique=True, postgresql_where=sa.text("project_id IS NOT NULL"))
    op.create_table(
        "catalog_article_revision",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("article_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_article.id", ondelete="CASCADE"), nullable=False),
        sa.Column("revision_code", sa.String(32), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("supersedes_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_article_revision.id"), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("user_account.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("approved_by", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("user_account.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snapshot", postgresql.JSONB(), nullable=True),
        sa.UniqueConstraint("article_id", "revision_code"),
        sa.CheckConstraint("status IN ('draft', 'approved', 'obsolete')", name="status_known"),
        sa.CheckConstraint(
            "(status = 'draft' AND snapshot IS NULL AND approved_by IS NULL AND approved_at IS NULL) OR "
            "(status IN ('approved', 'obsolete') AND snapshot IS NOT NULL "
            "AND approved_by IS NOT NULL AND approved_at IS NOT NULL)",
            name="approval_fields",
        ),
    )
    op.create_index("ix_catalog_article_revision_article_id", "catalog_article_revision", ["article_id"])
    op.create_index("uq_catalog_revision_draft", "catalog_article_revision", ["article_id"],
                    unique=True, postgresql_where=sa.text("status = 'draft'"))
    op.create_table(
        "catalog_revision_document",
        sa.Column("revision_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_article_revision.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("blob_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_blob.id", ondelete="RESTRICT"), primary_key=True),
    )
    op.create_table(
        "catalog_legacy_snapshot",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("article_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
    )
    op.create_index("ix_catalog_legacy_snapshot_article_id", "catalog_legacy_snapshot", ["article_id"])
    op.create_table(
        "catalog_legacy_snapshot_document",
        sa.Column("snapshot_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_legacy_snapshot.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("blob_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("catalog_blob.id", ondelete="RESTRICT"), primary_key=True),
    )
    op.create_index("ix_catalog_legacy_snapshot_document_blob_id", "catalog_legacy_snapshot_document", ["blob_id"])
    op.execute(
        "INSERT INTO catalog_article_revision (id, article_id, revision_code, status) "
        "SELECT gen_random_uuid(), id, COALESCE(NULLIF(btrim(revision), ''), 'R0'), 'draft' "
        "FROM catalog_article"
    )

    _capture_existing_work()


def _capture_existing_work() -> None:
    from app.modules.catalog.revisions import capture_legacy_article
    from app.modules.lacoste.catalogue import find_article
    from app.modules.lacoste.models import OperationalRecord

    with Session(bind=op.get_bind()) as db:
        snapshots = {}
        for project in db.scalars(sa.select(OperationalRecord).where(OperationalRecord.collection == "lojas")):
            rows = []
            for item in project.data.get("itens", []):
                article_key = item["artigoId"]
                if article_key not in snapshots:
                    article = find_article(db, article_key)
                    snapshots[article_key] = str(capture_legacy_article(db, article)) if article is not None else None
                if snapshots[article_key] is not None:
                    item = {**item, "legacySnapshotId": snapshots[article_key]}
                rows.append(item)
            if rows:
                project.data = {**project.data, "itens": rows}
        db.flush()


def downgrade() -> None:
    op.execute("""
        UPDATE lacoste_record
        SET data = jsonb_set(data, '{itens}', (
            SELECT coalesce(jsonb_agg(item - 'legacySnapshotId' - 'revisionId' ORDER BY position), '[]'::jsonb)
            FROM jsonb_array_elements(data->'itens') WITH ORDINALITY AS rows(item, position)
        ))
        WHERE collection = 'lojas' AND jsonb_typeof(data->'itens') = 'array'
    """)
    op.drop_table("catalog_legacy_snapshot_document")
    op.drop_table("catalog_legacy_snapshot")
    op.drop_table("catalog_revision_document")
    op.drop_index("uq_catalog_revision_draft", table_name="catalog_article_revision")
    op.drop_index("ix_catalog_article_revision_article_id", table_name="catalog_article_revision")
    op.drop_table("catalog_article_revision")
    op.drop_index("uq_catalog_article_project_reference", table_name="catalog_article")
    op.drop_index("uq_catalog_article_global_reference", table_name="catalog_article")
    op.create_unique_constraint("uq_catalog_article_reference", "catalog_article", ["reference"])
    op.drop_column("catalog_article", "project_id")
