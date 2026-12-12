"""Relational catalogue entities. Each cut-list row describes one component."""

from datetime import date
from uuid import UUID, uuid4

from sqlalchemy import JSON, CheckConstraint, ForeignKey, ForeignKeyConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Article(Base):
    __tablename__ = "catalog_article"
    __table_args__ = (CheckConstraint("furniture_quantity > 0", name="quantity_positive"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    reference: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(180))
    category: Mapped[str] = mapped_column(String(100))
    description: Mapped[str]
    dimensions: Mapped[str] = mapped_column(String(120))
    furniture_quantity: Mapped[int]
    list_date: Mapped[date]
    revision: Mapped[str] = mapped_column(String(32))
    updated_on: Mapped[date]
    assembly_steps: Mapped[list[str]] = mapped_column(JSON)

    components: Mapped[list["Component"]] = relationship(order_by="Component.position")
    documents: Mapped[list["Document"]] = relationship(
        order_by="Document.position", foreign_keys="Document.article_id"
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
        UniqueConstraint("article_id", "id"),
        UniqueConstraint("article_id", "position"),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint(
            "least(final_length, final_width, final_thickness, cut_length, cut_width, cut_thickness) > 0",
            name="dimensions_positive",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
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


class Document(Base):
    __tablename__ = "catalog_document"
    __table_args__ = (
        ForeignKeyConstraint(
            ["article_id", "component_id"],
            ["catalog_component.article_id", "catalog_component.id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("article_id", "position"),
        CheckConstraint(
            "(kind IN ('thumbnail', 'general') AND component_id IS NULL) "
            "OR (kind = 'component' AND component_id IS NOT NULL)",
            name="kind_matches_component",
        ),
        CheckConstraint("media_type IN ('image/png', 'application/pdf')", name="media_type_known"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    article_id: Mapped[UUID] = mapped_column(ForeignKey("catalog_article.id", ondelete="CASCADE"))
    component_id: Mapped[UUID | None]
    position: Mapped[int]
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(180))
    media_type: Mapped[str] = mapped_column(String(32))
