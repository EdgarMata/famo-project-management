"""Manual drawing commands, serialized against other edits to the same article."""

from datetime import UTC, datetime
from pathlib import Path
import re
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import Article, Blob, Document
from app.modules.catalog.revisions import ensure_editable
from app.modules.catalog.schemas import ArticleRead
from app.modules.catalog.service import find_article
from app.modules.catalog.storage import collect_unused_files, drawing_media_type, write_asset

DrawingKind = Literal["general", "component"]


def _piece_key(value: str) -> str:
    value = re.sub(r"^0?3\.4\s*[-_.]?\s*", "", value.upper())
    value = re.sub(r"\.[A-Z0-9]{2,4}$", "", value)
    return re.sub(r"[^A-Z0-9]", "", value)


def _link_by_name(article: Article, document: Document) -> None:
    if not document.match_component_name:
        return
    key = _piece_key(document.name)
    matching = [row.id for row in article.components if key and _piece_key(row.code) == key]
    document.component_id = matching[0] if len(matching) == 1 else None


def _find_link(article: Article, document_id: UUID) -> Document:
    for document in article.documents:
        if document.id == document_id:
            return document
    raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")


def _save(db: Session, article: Article) -> ArticleRead:
    article.updated_on = datetime.now(UTC).date()
    db.flush()
    # Read in persisted order while the transaction still owns the article lock.
    db.expire(article, ["documents"])
    payload = ArticleRead.model_validate(article)
    db.commit()
    return payload


def add_drawing(
    db: Session, article_id: UUID, kind: DrawingKind, filename: str, data: bytes, root: Path,
) -> ArticleRead:
    media_type = drawing_media_type(data)
    filename = filename.replace("\\", "/").rsplit("/", 1)[-1]
    filename = "".join(char for char in filename if char.isprintable())[:255] or "Desenho"
    name = re.sub(r"\.[^.]+$", "", filename)[:180]
    article = find_article(db, article_id, lock=True)
    ensure_editable(db, article.id)
    asset_id = uuid4()

    # Flush database constraints before touching the volume. Commit only after the file exists.
    db.add(Blob(id=asset_id, original_name=filename, size_bytes=len(data), lacoste_mime=media_type))
    db.flush()
    document = Document(
        id=asset_id, name=name, kind=kind, media_type=media_type,
        position=max((item.position for item in article.documents), default=-1) + 1,
        match_component_name=kind == "component",
    )
    _link_by_name(article, document)
    article.documents.append(document)
    db.flush()
    try:
        write_asset(root / str(asset_id), data)
    except OSError as error:
        raise AppError(status_code=507, code="quota_or_state", message="armazenamento cheio") from error
    # Keep the file if the outcome of the database commit is unknown.
    return _save(db, article)


def rename_drawing(db: Session, article_id: UUID, document_id: UUID, name: str) -> ArticleRead:
    article = find_article(db, article_id, lock=True)
    ensure_editable(db, article.id)
    document = _find_link(article, document_id)
    document.name = name.strip()
    _link_by_name(article, document)
    return _save(db, article)


def move_drawing_forward(db: Session, article_id: UUID, document_id: UUID) -> ArticleRead:
    article = find_article(db, article_id, lock=True)
    ensure_editable(db, article.id)
    document = _find_link(article, document_id)
    is_component = document.kind == "component"
    previous = next(
        (item for item in reversed(article.documents)
         if item.position < document.position and (item.kind == "component") == is_component),
        None,
    )
    if previous is not None:
        # Keep the article-wide unique positions valid throughout the swap.
        position = document.position
        document.position = max(item.position for item in article.documents) + 1
        db.flush()
        document_position = previous.position
        previous.position = position
        db.flush()
        document.position = document_position
    return _save(db, article)


def remove_drawing(db: Session, article_id: UUID, document_id: UUID, root: Path) -> ArticleRead:
    article = find_article(db, article_id, lock=True)
    ensure_editable(db, article.id)
    article.documents.remove(_find_link(article, document_id))
    payload = _save(db, article)
    collect_unused_files(db, root)
    return payload
