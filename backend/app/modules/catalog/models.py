"""Relational catalogue entities. Each cut-list row describes one component."""

from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON, CheckConstraint, ForeignKey, ForeignKeyConstraint, Index, PrimaryKeyConstraint, String,
    UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Article(Base):
    __tablename__ = "catalog_article"
    __table_args__ = (
        CheckConstraint("furniture_quantity > 0", name="quantity_positive"),
        Index("uq_catalog_article_global_reference", "reference", unique=True,
              postgresql_where=text("project_id IS NULL")),
        Index("uq_catalog_article_project_reference", "project_id", "reference", unique=True,
              postgresql_where=text("project_id IS NOT NULL")),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    lacoste_id: Mapped[str | None] = mapped_column(String(500), unique=True)
    lacoste_data: Mapped[dict | None] = mapped_column(JSONB)
    reference: Mapped[str] = mapped_column(String(64))
    project_id: Mapped[str | None] = mapped_column(String(500))
    name: Mapped[str] = mapped_column(String(180))
    category: Mapped[str] = mapped_column(String(100))
    description: Mapped[str]
    dimensions: Mapped[str] = mapped_column(String(120))
    furniture_quantity: Mapped[int]
    list_date: Mapped[date | None]
    revision: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_on: Mapped[date]
    assembly_steps: Mapped[list[str]] = mapped_column(JSON)

    components: Mapped[list["Component"]] = relationship(
        order_by="Component.position", cascade="all, delete-orphan", passive_deletes=True,
    )
    documents: Mapped[list["Document"]] = relationship(
        order_by=lambda: (Document.kind == "component", Document.position),
        foreign_keys="Document.article_id",
        cascade="all, delete-orphan", passive_deletes=True,
    )


class Material(Base):
    __tablename__ = "catalog_material"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(140), unique=True)
    cut_group: Mapped[str] = mapped_column(String(180))
    kind: Mapped[str] = mapped_column(String(32))


class Component(Base):
    __tablename__ = "catalog_component"
    __table_args__ = (
        PrimaryKeyConstraint("article_id", "id"),
        UniqueConstraint("article_id", "position"),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint(
            "least(final_length, final_width, final_thickness, cut_length, cut_width, cut_thickness) > 0",
            name="dimensions_positive",
        ),
    )

    id: Mapped[UUID] = mapped_column(default=uuid4)
    article_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_article.id", ondelete="CASCADE"))
    material_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_material.id"), index=True)
    position: Mapped[int]
    code: Mapped[str] = mapped_column(String(80))
    notes: Mapped[str]
    quantity: Mapped[int]
    final_length: Mapped[int]
    final_width: Mapped[int]
    final_thickness: Mapped[int]
    cut_length: Mapped[int]
    cut_width: Mapped[int]
    cut_thickness: Mapped[int]
    cnc_program: Mapped[str] = mapped_column(String(100))
    cnc_module: Mapped[str] = mapped_column(String(32))
    cnc: Mapped[bool]
    edge_c1: Mapped[str] = mapped_column(String(32))
    edge_c2: Mapped[str] = mapped_column(String(32))
    edge_l1: Mapped[str] = mapped_column(String(32))
    edge_l2: Mapped[str] = mapped_column(String(32))
    grain: Mapped[str] = mapped_column(String(32))
    steps: Mapped[list[str]] = mapped_column(JSON)

    material: Mapped[Material] = relationship()


class Blob(Base):
    __tablename__ = "catalog_blob"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    lacoste_id: Mapped[str | None] = mapped_column(String(500), unique=True)
    lacoste_mime: Mapped[str | None] = mapped_column(String(32))
    retain_until: Mapped[datetime | None]
    original_name: Mapped[str | None] = mapped_column(String(255))
    size_bytes: Mapped[int | None]


class Document(Base):
    __tablename__ = "catalog_document"
    __table_args__ = (
        PrimaryKeyConstraint("article_id", "id"),
        ForeignKeyConstraint(
            ["article_id", "component_id"],
            ["catalog_component.article_id", "catalog_component.id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("article_id", "position"),
        CheckConstraint(
            "(kind IN ('thumbnail', 'general') AND component_id IS NULL AND NOT match_component_name) "
            "OR (kind = 'component' AND (component_id IS NOT NULL OR match_component_name))",
            name="kind_matches_component",
        ),
        CheckConstraint(
            "media_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf')",
            name="media_type_known",
        ),
    )

    id: Mapped[UUID] = mapped_column(ForeignKey("catalog_blob.id"), index=True)
    article_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_article.id", ondelete="CASCADE"))
    lacoste_data: Mapped[dict | None] = mapped_column(JSONB)
    component_id: Mapped[UUID | None]
    match_component_name: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    position: Mapped[int]
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(180))
    media_type: Mapped[str] = mapped_column(String(32))


class ArticleRevision(Base):
    __tablename__ = "catalog_article_revision"
    __table_args__ = (
        UniqueConstraint("article_id", "revision_code"),
        CheckConstraint("status IN ('draft', 'approved', 'obsolete')", name="status_known"),
        CheckConstraint(
            "(status = 'draft' AND snapshot IS NULL AND approved_by IS NULL AND approved_at IS NULL) OR "
            "(status IN ('approved', 'obsolete') AND snapshot IS NOT NULL "
            "AND approved_by IS NOT NULL AND approved_at IS NOT NULL)",
            name="approval_fields",
        ),
        Index("uq_catalog_revision_draft", "article_id", unique=True,
              postgresql_where=text("status = 'draft'")),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    article_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_article.id", ondelete="CASCADE"), index=True)
    bom_version: Mapped[int] = mapped_column(server_default=text("0"))
    revision_code: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16))
    supersedes_id: Mapped[UUID | None] = mapped_column(ForeignKey("catalog_article_revision.id"))
    created_by: Mapped[UUID | None] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    approved_by: Mapped[UUID | None] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    approved_at: Mapped[datetime | None]
    snapshot: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class RevisionDocument(Base):
    __tablename__ = "catalog_revision_document"

    revision_id: Mapped[UUID] = mapped_column(
        ForeignKey("catalog_article_revision.id", ondelete="CASCADE"), primary_key=True
    )
    blob_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_blob.id", ondelete="RESTRICT"), primary_key=True)


class LegacyArticleSnapshot(Base):
    """Technical content captured without a recorded approval."""

    __tablename__ = "catalog_legacy_snapshot"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    article_id: Mapped[UUID] = mapped_column(index=True)
    snapshot: Mapped[dict] = mapped_column(JSONB)


class LegacySnapshotDocument(Base):
    __tablename__ = "catalog_legacy_snapshot_document"

    snapshot_id: Mapped[UUID] = mapped_column(
        ForeignKey("catalog_legacy_snapshot.id", ondelete="CASCADE"), primary_key=True
    )
    blob_id: Mapped[UUID] = mapped_column(
        ForeignKey("catalog_blob.id", ondelete="RESTRICT"), primary_key=True, index=True
    )


class BomLine(Base):
    """Occurrence IDs survive revision copies. Position orders the revision's flat list."""

    __tablename__ = "catalog_bom_line"
    __table_args__ = (
        ForeignKeyConstraint(["revision_id", "parent_id"], ["catalog_bom_line.revision_id", "catalog_bom_line.id"],
                             deferrable=True, initially="DEFERRED"),
        UniqueConstraint("revision_id", "position"),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("kind IN ('assembly', 'part', 'hardware')", name="kind_known"),
        CheckConstraint("id <> parent_id AND revision_id <> child_revision_id", name="no_self_link"),
    )

    revision_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_article_revision.id", ondelete="CASCADE"),
                                             primary_key=True)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    position: Mapped[int]
    parent_id: Mapped[UUID | None]
    child_revision_id: Mapped[UUID | None] = mapped_column(ForeignKey("catalog_article_revision.id"))
    kind: Mapped[str] = mapped_column(String(12))
    name: Mapped[str] = mapped_column(String(180))
    reference: Mapped[str] = mapped_column(String(80))
    material: Mapped[str] = mapped_column(String(140))
    finish: Mapped[str] = mapped_column(String(140))
    quantity: Mapped[int]
    raw_length: Mapped[int | None]
    raw_width: Mapped[int | None]
    raw_thickness: Mapped[int | None]
    cut_length: Mapped[int | None]
    cut_width: Mapped[int | None]
    cut_thickness: Mapped[int | None]
