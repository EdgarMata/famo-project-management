"""Catalogue endpoints protected by session, with superadmin-only writes."""

from pathlib import Path
from urllib.parse import unquote
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.catalog import drawings, service
from app.modules.catalog.models import Article, Blob, Document
from app.modules.catalog.schemas import ArticleCard, ArticleRead, ArticleWrite, DocumentRead, DrawingName
from app.modules.catalog.storage import MAX_DRAWING_BYTES
from app.modules.identity.dependencies import (
    get_app_settings, get_current_user, require_csrf, require_superadmin,
)

router = APIRouter(
    prefix="/articles", tags=["catalogue"], dependencies=[Depends(get_current_user)]
)
editor_only = [Depends(require_superadmin), Depends(require_csrf)]
private_headers = {"Cache-Control": "private, no-store"}


@router.get("", response_model=list[ArticleCard])
def list_articles(response: Response, db: Session = Depends(get_db_session)) -> list[ArticleCard]:
    response.headers.update(private_headers)
    articles = db.scalars(service.article_query().order_by(Article.reference))
    result = []
    for article in articles:
        thumbnail = next((doc for doc in article.documents if doc.kind != "component"), None)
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


@router.get("/categories")
def list_categories(response: Response, db: Session = Depends(get_db_session)) -> list[str]:
    response.headers.update(private_headers)
    return list(
        db.scalars(select(Article.category).where(Article.category != "").distinct().order_by(Article.category))
    )


@router.get("/{article_id}", response_model=ArticleRead)
def get_article(
    article_id: UUID, response: Response, db: Session = Depends(get_db_session)
) -> ArticleRead:
    response.headers.update(private_headers)
    return ArticleRead.model_validate(service.find_article(db, article_id))


@router.post("", status_code=201, response_model=ArticleRead, dependencies=editor_only)
def create_article(
    fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session)
) -> ArticleRead:
    response.headers.update(private_headers)
    return service.create_article(db, fields)


@router.put("/{article_id}", response_model=ArticleRead, dependencies=editor_only)
def edit_article(
    article_id: UUID, fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session)
) -> ArticleRead:
    response.headers.update(private_headers)
    return service.edit_article(db, article_id, fields)


@router.post("/{article_id}/duplicate", status_code=201, response_model=ArticleRead, dependencies=editor_only)
def duplicate_article(
    article_id: UUID, fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session)
) -> ArticleRead:
    response.headers.update(private_headers)
    return service.duplicate_article(db, article_id, fields)


@router.delete("/{article_id}", status_code=204, dependencies=editor_only)
def delete_article(
    article_id: UUID,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> Response:
    service.delete_article(db, article_id, Path(settings.document_storage_path))
    return Response(status_code=204, headers=private_headers)


@router.get("/{article_id}/documents/{document_id}")
def get_document(
    article_id: UUID,
    document_id: UUID,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> FileResponse:
    # Hold a shared file-row lock until the response is sent so cleanup cannot unlink it mid-read.
    result = db.execute(
        select(Document, Blob.original_name)
        .join(Blob)
        .where(Document.article_id == article_id, Document.id == document_id)
        .with_for_update(read=True, of=Blob)
    ).one_or_none()
    path = Path(settings.document_storage_path) / str(document_id)
    if result is None or not path.is_file():
        raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")
    document, original_name = result
    return FileResponse(
        path,
        media_type=document.media_type,
        filename=original_name or document.name,
        content_disposition_type="inline",
        headers={**private_headers, "X-Content-Type-Options": "nosniff"},
    )


@router.post("/{article_id}/documents", status_code=201, response_model=ArticleRead, dependencies=editor_only)
async def upload_drawing(
    article_id: UUID,
    kind: drawings.DrawingKind,
    request: Request,
    response: Response,
    x_file_name: str = Header(max_length=4096),
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> ArticleRead:
    try:
        filename = unquote(x_file_name, errors="strict")
    except UnicodeDecodeError as error:
        raise AppError(status_code=422, code="invalid_filename", message="Nome de ficheiro inválido.") from error
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_DRAWING_BYTES:
            raise AppError(status_code=413, code="too_large", message="ficheiro acima de 20 MB")
        data.extend(chunk)
    response.headers.update(private_headers)
    return await run_in_threadpool(
        drawings.add_drawing, db, article_id, kind, filename, bytes(data), Path(settings.document_storage_path)
    )


@router.patch("/{article_id}/documents/{document_id}", response_model=ArticleRead, dependencies=editor_only)
def rename_drawing(
    article_id: UUID, document_id: UUID, fields: DrawingName, response: Response,
    db: Session = Depends(get_db_session),
) -> ArticleRead:
    response.headers.update(private_headers)
    return drawings.rename_drawing(db, article_id, document_id, fields.name)


@router.post("/{article_id}/documents/{document_id}/move-forward", response_model=ArticleRead, dependencies=editor_only)
def move_drawing_forward(
    article_id: UUID, document_id: UUID, response: Response, db: Session = Depends(get_db_session),
) -> ArticleRead:
    response.headers.update(private_headers)
    return drawings.move_drawing_forward(db, article_id, document_id)


@router.delete("/{article_id}/documents/{document_id}", response_model=ArticleRead, dependencies=editor_only)
def remove_drawing(
    article_id: UUID, document_id: UUID, response: Response,
    db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings),
) -> ArticleRead:
    response.headers.update(private_headers)
    return drawings.remove_drawing(db, article_id, document_id, Path(settings.document_storage_path))
