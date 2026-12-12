"""Article writes and cleanup of files with no remaining catalogue links."""

from datetime import UTC, datetime
import logging
from pathlib import Path
from uuid import UUID, uuid4

from psycopg.errors import UniqueViolation
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.modules.catalog.models import Article, Blob, Component, Document
from app.modules.catalog.schemas import ArticleRead, ArticleWrite

logger = logging.getLogger("app.catalog")

# Technical fields of the cut-list row that the Lacoste copy preserves.
_component_fields = (
    "id", "material_id", "position", "code", "notes", "quantity",
    "final_length", "final_width", "final_thickness", "cut_length", "cut_width", "cut_thickness",
    "cnc_program", "cnc_module", "cnc", "edge_c1", "edge_c2", "edge_l1", "edge_l2", "grain",
)


def article_query():
    return select(Article).options(
        selectinload(Article.components).selectinload(Component.material),
        selectinload(Article.documents),
    )


def find_article(db: Session, article_id: UUID, *, lock: bool = False) -> Article:
    query = article_query().where(Article.id == article_id)
    article = db.scalar(query.with_for_update() if lock else query)
    if article is None:
        raise AppError(status_code=404, code="article_not_found", message="Artigo não encontrado.")
    return article


def _save(db: Session, article: Article, documents: list[Document] | None = None) -> ArticleRead:
    try:
        if documents:
            db.flush()
            article.documents = documents
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if (
            isinstance(error.orig, UniqueViolation)
            and error.orig.diag.constraint_name == "uq_catalog_article_reference"
        ):
            raise AppError(
                status_code=409, code="article_reference_exists",
                message="Já existe um artigo com esta referência.",
            ) from error
        raise
    return ArticleRead.model_validate(find_article(db, article.id))


def create_article(db: Session, fields: ArticleWrite) -> ArticleRead:
    article = Article(
        **fields.model_dump(), furniture_quantity=1, revision="", updated_on=datetime.now(UTC).date(),
        assembly_steps=[],
    )
    db.add(article)
    return _save(db, article)


def edit_article(db: Session, article_id: UUID, fields: ArticleWrite) -> ArticleRead:
    article = find_article(db, article_id, lock=True)
    for name, value in fields.model_dump().items():
        setattr(article, name, value)
    article.updated_on = datetime.now(UTC).date()
    return _save(db, article)


def duplicate_article(db: Session, article_id: UUID, fields: ArticleWrite) -> ArticleRead:
    source = find_article(db, article_id, lock=True)
    target = Article(
        id=uuid4(), **fields.model_dump(), furniture_quantity=source.furniture_quantity,
        revision=source.revision, list_date=source.list_date, assembly_steps=list(source.assembly_steps),
        updated_on=datetime.now(UTC).date(),
    )
    db.add(target)
    target.components = [
        Component(
            **{field: getattr(row, field) for field in _component_fields},
            steps=list(row.steps),
        )
        for row in source.components
    ]
    documents = [
        Document(
            id=doc.id, component_id=doc.component_id, position=doc.position,
            kind=doc.kind, name=doc.name, media_type=doc.media_type,
        )
        for doc in source.documents
    ]
    return _save(db, target, documents)


def delete_article(db: Session, article_id: UUID, root: Path) -> None:
    # Let PostgreSQL cascade catalogue links, then collect unused files after commit.
    article = db.scalar(select(Article).where(Article.id == article_id).with_for_update())
    if article is None:
        raise AppError(status_code=404, code="article_not_found", message="Artigo não encontrado.")
    db.delete(article)
    db.commit()

    used = select(Document.id).where(Document.id == Blob.id).exists()
    orphan_ids = db.scalars(select(Blob.id).where(~used).order_by(Blob.id)).all()
    for asset_id in orphan_ids:
        blob = db.scalar(select(Blob).where(Blob.id == asset_id).with_for_update())
        if blob is None or db.scalar(select(Document.id).where(Document.id == asset_id).limit(1)) is not None:
            continue
        try:
            (root / str(asset_id)).unlink(missing_ok=True)
        except OSError:
            # Keep its record so a later deletion can retry the cleanup.
            logger.warning("Não foi possível remover um ficheiro de desenho sem referências.", exc_info=True)
        else:
            db.delete(blob)
    db.commit()
