"""Catalogue endpoints protected by session, with live authorization."""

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
from app.modules.catalog import bom, drawings, revisions, service
from app.modules.catalog.models import Article, ArticleRevision, Blob, Document, RevisionDocument
from app.modules.catalog.schemas import (
    ArticleCard, ArticleRead, ArticleWrite, BomRead, BomWrite, DocumentRead, DrawingName, RevisionCreate, RevisionRead,
)
from app.modules.catalog.storage import MAX_DRAWING_BYTES
from app.modules.identity.permissions import Access, forbidden
from app.modules.identity.models import UserAccount
from app.modules.lacoste.service import lock_workspace
from app.modules.identity.dependencies import (
    get_access, get_app_settings, get_current_user, require_csrf,
)

router = APIRouter(
    prefix="/articles", tags=["catalogue"], dependencies=[Depends(get_current_user)]
)
def require_global_editor(access: Access = Depends(get_access)) -> None:
    if not all(access.global_action(action) for action in ("technical.edit", "work.read", "drawings.read")):
        raise forbidden()


editor_only = [Depends(require_global_editor), Depends(require_csrf)]
private_headers = {"Cache-Control": "private, no-store"}


@router.get("", response_model=list[ArticleCard])
def list_articles(response: Response, db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> list[ArticleCard]:
    response.headers.update(private_headers)
    query = service.article_query().order_by(Article.reference, Article.project_id.nullsfirst(), Article.id)
    allowed = access.catalogue_ids("work.read")
    articles = db.scalars(query if allowed is None else query.where(Article.id.in_(allowed)))
    result = []
    for article in articles:
        thumbnail = next((doc for doc in article.documents if doc.kind != "component" and access.drawing_allowed(doc)), None)
        result.append(ArticleCard(
            id=article.id,
            workspace_id=article.lacoste_id or str(article.id),
            reference=article.reference,
            project_id=article.project_id,
            name=article.name,
            category=article.category,
            description=article.description,
            thumbnail=DocumentRead.model_validate(thumbnail) if thumbnail else None,
            component_count=len(article.components),
            search_terms=[term for row in article.components for term in (row.code, row.cnc_program)],
        ))
    return result


@router.get("/categories")
def list_categories(response: Response, db: Session = Depends(get_db_session),
                    access: Access = Depends(get_access)) -> list[str]:
    response.headers.update(private_headers)
    query = select(Article.category).where(Article.category != "").distinct().order_by(Article.category)
    allowed = access.catalogue_ids("work.read")
    return list(db.scalars(query if allowed is None else query.where(Article.id.in_(allowed))))


def visible_article(db: Session, access: Access, article_id: UUID) -> ArticleRead:
    allowed = access.catalogue_ids("work.read")
    if allowed is not None and article_id not in allowed:
        raise forbidden()
    article = service.find_article(db, article_id)
    return ArticleRead.model_validate(article).model_copy(update={
        "documents": [DocumentRead.model_validate(doc) for doc in article.documents if access.drawing_allowed(doc)],
    })


@router.get("/{article_id}", response_model=ArticleRead)
def get_article(article_id: UUID, response: Response, db: Session = Depends(get_db_session),
                access: Access = Depends(get_access)) -> ArticleRead:
    response.headers.update(private_headers)
    return visible_article(db, access, article_id)


@router.post("", status_code=201, response_model=ArticleRead, dependencies=editor_only)
def create_article(
    fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session),
    user: UserAccount = Depends(get_current_user),
) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    return service.create_article(db, fields, user.id)


@router.put("/{article_id}", response_model=ArticleRead, dependencies=[Depends(require_csrf)])
def edit_article(article_id: UUID, fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session),
                 access: Access = Depends(get_access)) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    access.require_article_edit(article_id)
    service.edit_article(db, article_id, fields)
    # The write response must also respect drawing and catalogue read permissions.
    return visible_article(db, access, article_id)


@router.post("/{article_id}/duplicate", status_code=201, response_model=ArticleRead, dependencies=editor_only)
def duplicate_article(
    article_id: UUID, fields: ArticleWrite, response: Response, db: Session = Depends(get_db_session),
    user: UserAccount = Depends(get_current_user),
) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    return service.duplicate_article(db, article_id, fields, user.id)


@router.delete("/{article_id}", status_code=204, dependencies=editor_only)
def delete_article(
    article_id: UUID,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> Response:
    lock_workspace(db)
    service.delete_article(db, article_id, Path(settings.document_storage_path))
    return Response(status_code=204, headers=private_headers)


@router.get("/{article_id}/documents/{document_id}")
def get_document(
    article_id: UUID,
    document_id: UUID,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    access: Access = Depends(get_access),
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
    if not access.drawing_allowed(document):
        raise forbidden()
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
    lock_workspace(db)
    return await run_in_threadpool(
        drawings.add_drawing, db, article_id, kind, filename, bytes(data), Path(settings.document_storage_path)
    )


@router.patch("/{article_id}/documents/{document_id}", response_model=ArticleRead, dependencies=editor_only)
def rename_drawing(
    article_id: UUID, document_id: UUID, fields: DrawingName, response: Response,
    db: Session = Depends(get_db_session),
) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    return drawings.rename_drawing(db, article_id, document_id, fields.name)


@router.post("/{article_id}/documents/{document_id}/move-forward", response_model=ArticleRead, dependencies=editor_only)
def move_drawing_forward(
    article_id: UUID, document_id: UUID, response: Response, db: Session = Depends(get_db_session),
) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    return drawings.move_drawing_forward(db, article_id, document_id)


@router.delete("/{article_id}/documents/{document_id}", response_model=ArticleRead, dependencies=editor_only)
def remove_drawing(
    article_id: UUID, document_id: UUID, response: Response,
    db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings),
) -> ArticleRead:
    response.headers.update(private_headers)
    lock_workspace(db)
    return drawings.remove_drawing(db, article_id, document_id, Path(settings.document_storage_path))


def revision_read(revision: ArticleRevision, access: Access) -> RevisionRead:
    payload = RevisionRead.model_validate(revision)
    if payload.snapshot and not access.global_action("drawings.read"):
        snapshot = dict(payload.snapshot)
        snapshot["article"] = {**snapshot["article"], "documents": []}
        snapshot["workspace"] = {
            key: value for key, value in snapshot["workspace"].items()
            if key not in {"desenhosGerais", "componentes"}
        }
        payload.snapshot = snapshot
    return payload


@router.get("/{article_id}/revisions", response_model=list[RevisionRead])
def list_revisions(article_id: UUID, response: Response, db: Session = Depends(get_db_session),
                   access: Access = Depends(get_access)) -> list[RevisionRead]:
    response.headers.update(private_headers)
    visible_article(db, access, article_id)
    return [revision_read(row, access) for row in revisions.list_revisions(db, article_id)]


@router.get("/{article_id}/revisions/{revision_id}", response_model=RevisionRead)
def get_revision(article_id: UUID, revision_id: UUID, response: Response, db: Session = Depends(get_db_session),
                 access: Access = Depends(get_access)) -> RevisionRead:
    response.headers.update(private_headers)
    visible_article(db, access, article_id)
    return revision_read(revisions.find_revision(db, article_id, revision_id), access)


@router.post("/{article_id}/revisions", status_code=201, response_model=RevisionRead,
             dependencies=[Depends(require_csrf)])
def create_revision(article_id: UUID, fields: RevisionCreate, response: Response,
                    db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> RevisionRead:
    response.headers.update(private_headers)
    access.require_article_edit(article_id)
    return revision_read(revisions.create_draft(db, article_id, fields.revision_code, access.user.id), access)


@router.post("/{article_id}/revisions/{revision_id}/approve", response_model=RevisionRead,
             dependencies=[Depends(require_csrf)])
def approve_revision(article_id: UUID, revision_id: UUID, response: Response, bom_version: int = 0,
                     db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> RevisionRead:
    response.headers.update(private_headers)
    if not access.global_action("revision.validate"):
        raise forbidden()
    visible_article(db, access, article_id)
    return revision_read(revisions.approve(db, article_id, revision_id, access.user.id, bom_version), access)


@router.get("/{article_id}/revisions/{revision_id}/documents/{document_id}")
def get_revision_document(article_id: UUID, revision_id: UUID, document_id: UUID,
                          db: Session = Depends(get_db_session),
                          settings: Settings = Depends(get_app_settings),
                          access: Access = Depends(get_access)) -> FileResponse:
    visible_article(db, access, article_id)
    if not access.global_action("drawings.read"):
        raise forbidden()
    revision = revisions.find_revision(db, article_id, revision_id)
    blob = db.scalar(
        select(Blob).join(RevisionDocument, RevisionDocument.blob_id == Blob.id)
        .where(RevisionDocument.revision_id == revision_id, Blob.id == document_id)
        .with_for_update(read=True, of=Blob)
    )
    documents = revision.snapshot["article"]["documents"] if revision.snapshot else []
    document = next((row for row in documents if row["id"] == str(document_id)), None)
    path = Path(settings.document_storage_path) / str(document_id)
    if blob is None or document is None or not path.is_file():
        raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")
    return FileResponse(
        path, media_type=document["media_type"], filename=blob.original_name or document["name"],
        content_disposition_type="inline",
        headers={**private_headers, "X-Content-Type-Options": "nosniff"},
    )


@router.get("/{article_id}/revisions/{revision_id}/bom")
def get_bom(article_id: UUID, revision_id: UUID, response: Response, db: Session = Depends(get_db_session),
            access: Access = Depends(get_access)) -> BomRead:
    response.headers.update(private_headers)
    # Read the revision, its lines and any starting cut list as one view.
    lock_workspace(db, shared=True)
    article = visible_article(db, access, article_id)
    revision = revisions.find_revision(db, article_id, revision_id)
    return bom.read(db, revision, article)


@router.put("/{article_id}/revisions/{revision_id}/bom", dependencies=[Depends(require_csrf)])
def save_bom(article_id: UUID, revision_id: UUID, payload: BomWrite, response: Response,
             db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> BomRead:
    response.headers.update(private_headers)
    if not access.global_action("library.bom"):
        raise forbidden()
    visible_article(db, access, article_id)
    lock_workspace(db)
    return bom.save(db, revisions.find_revision(db, article_id, revision_id), payload)
