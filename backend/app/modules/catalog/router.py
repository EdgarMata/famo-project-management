"""Authenticated article list, detail and document responses."""

from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.catalog.models import Article, Component, Document
from app.modules.catalog.schemas import ArticleCard, ArticleRead, DocumentRead
from app.modules.identity.dependencies import get_app_settings, get_current_user

router = APIRouter(
    prefix="/articles", tags=["catalogue"], dependencies=[Depends(get_current_user)]
)


def _article_query():
    return select(Article).options(
        selectinload(Article.components).selectinload(Component.material),
        selectinload(Article.documents),
    )


@router.get("", response_model=list[ArticleCard])
def list_articles(response: Response, db: Session = Depends(get_db_session)) -> list[ArticleCard]:
    response.headers["Cache-Control"] = "private, no-store"
    articles = db.scalars(_article_query().order_by(Article.reference))
    result = []
    for article in articles:
        thumbnail = next((doc for doc in article.documents if doc.kind == "thumbnail"), None)
        result.append(ArticleCard(
            id=article.id,
            reference=article.reference,
            name=article.name,
            category=article.category,
            description=article.description,
            thumbnail=DocumentRead.model_validate(thumbnail) if thumbnail else None,
            component_count=len(article.components),
            search_terms=[term for row in article.components for term in (row.code, row.cnc_program)],
        ))
    return result


@router.get("/{article_id}", response_model=ArticleRead)
def get_article(
    article_id: UUID, response: Response, db: Session = Depends(get_db_session)
) -> ArticleRead:
    response.headers["Cache-Control"] = "private, no-store"
    article = db.scalar(_article_query().where(Article.id == article_id))
    if article is None:
        raise AppError(status_code=404, code="article_not_found", message="Artigo não encontrado.")
    return ArticleRead.model_validate(article)


@router.get("/{article_id}/documents/{document_id}")
def get_document(
    article_id: UUID,
    document_id: UUID,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> FileResponse:
    document = db.scalar(
        select(Document).where(Document.id == document_id, Document.article_id == article_id)
    )
    path = Path(settings.document_storage_path) / str(document_id)
    if document is None or not path.is_file():
        raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")
    return FileResponse(
        path,
        media_type=document.media_type,
        filename=document.name,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
