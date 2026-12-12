"""Authenticated routes for the operational workspace and Lacoste backup format."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import unquote

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings
from app.core.errors import AppError
from app.db.session import get_db_session
from app.modules.catalog.models import Blob, Document
from app.modules.catalog.storage import MAX_DRAWING_BYTES, collect_unused_files, drawing_media_type, write_asset
from app.modules.identity.dependencies import get_app_settings, get_current_user, require_csrf, require_superadmin
from app.modules.identity.models import UserAccount
from app.modules.lacoste import service
from app.modules.lacoste.catalogue import create_blob
from app.modules.lacoste.contract import Collection, ImportInput, ProfileInput, RecordInput, check_id, internal_id

router = APIRouter(prefix="/lacoste", tags=["Lacoste"], dependencies=[Depends(get_current_user)])
editor = [Depends(require_superadmin), Depends(require_csrf)]


@router.get("/snapshot")
def read_snapshot(request: Request, db: Session = Depends(get_db_session)) -> Response:
    body = json.dumps(service.snapshot(db), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    etag = '"' + sha256(body).hexdigest() + '"'
    headers = {"Cache-Control": "private, no-store", "ETag": etag}
    if request.headers.get("If-None-Match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(body, media_type="application/json", headers=headers)


@router.post("/profiles")
def profiles(payload: ProfileInput, db: Session = Depends(get_db_session)) -> dict:
    from uuid import UUID

    importable = []
    for key in payload.ids:
        try:
            importable.append(UUID(key))
        except ValueError:
            continue
    records = db.scalars(select(UserAccount).where(UserAccount.id.in_(importable))).all()
    known = {str(record.id): {"name": record.display_name} for record in records}
    return {key: known[key] for key in payload.ids if key in known}


@router.put("/docs/{collection}/{key}", status_code=204, dependencies=editor)
def save_record(collection: Collection, key: str, data: dict,
                db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings)) -> Response:
    record = RecordInput(collection=collection, id=key, data=data)
    service.import_records(db, ImportInput(records=[record], replace=True), Path(settings.document_storage_path))
    return Response(status_code=204)


@router.delete("/docs/{collection}/{key}", status_code=204, dependencies=editor)
def remove_record(collection: Collection, key: str,
                  db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings)) -> Response:
    service.delete_record(db, collection, check_id(key), Path(settings.document_storage_path))
    return Response(status_code=204)


@router.post("/import/docs", dependencies=editor)
def import_docs(payload: ImportInput, db: Session = Depends(get_db_session),
                settings: Settings = Depends(get_app_settings)) -> dict:
    return service.import_records(db, payload, Path(settings.document_storage_path))


@router.get("/assets")
def list_assets(db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings)) -> list[dict]:
    root = Path(settings.document_storage_path)
    return [
        {"id": blob.lacoste_id or str(blob.id), "name": blob.original_name, "size": blob.size_bytes,
         "mime": blob.lacoste_mime}
        for blob in db.scalars(select(Blob).order_by(Blob.id))
        if (file := root / str(blob.id)).is_file()
    ]


def _store_upload(db: Session, root: Path, key: str, filename: str, content: bytes) -> dict:
    mime = drawing_media_type(content)
    service.lock_workspace(db)
    blob = create_blob(db, key)
    # A staged upload can temporarily have no article. Do not collect it before linking.
    blob.retain_until = datetime.now(UTC) + timedelta(hours=1)
    blob.lacoste_mime = mime
    blob.original_name = filename
    blob.size_bytes = len(content)
    db.execute(update(Document).where(Document.id == blob.id).values(media_type=mime))
    db.flush()
    try:
        write_asset(root / str(blob.id), content)
    except OSError as error:
        raise AppError(status_code=507, code="quota_or_state", message="armazenamento cheio") from error
    db.commit()
    return {"id": key, "sizeBytes": len(content), "mime": mime}


@router.put("/assets/{key}", dependencies=editor)
async def upload_asset(key: str, request: Request, x_file_name: str = Header(default="Desenho", max_length=4096),
                       db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings)) -> dict:
    check_id(key)
    filename = unquote(x_file_name).replace("\\", "/").rsplit("/", 1)[-1]
    filename = "".join(char for char in filename if char.isprintable())[:255] or "Desenho"
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_DRAWING_BYTES:
            raise AppError(status_code=413, code="too_large", message="ficheiro acima de 20 MB")
        data.extend(chunk)
    return await run_in_threadpool(_store_upload, db, Path(settings.document_storage_path), key, filename, bytes(data))


@router.get("/assets/{key}")
def read_asset(key: str, db: Session = Depends(get_db_session),
               settings: Settings = Depends(get_app_settings)) -> FileResponse:
    asset_id = internal_id("blob", check_id(key))
    blob = db.scalar(select(Blob).where(Blob.id == asset_id).with_for_update(read=True))
    file = Path(settings.document_storage_path) / str(asset_id)
    if blob is None or not file.is_file():
        raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")
    mime = blob.lacoste_mime or db.scalar(select(Document.media_type).where(Document.id == asset_id).limit(1))
    return FileResponse(
        file, media_type=mime or "application/octet-stream", filename=blob.original_name,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/assets/{key}", status_code=204, dependencies=editor)
def remove_asset(key: str, db: Session = Depends(get_db_session),
                 settings: Settings = Depends(get_app_settings)) -> Response:
    service.lock_workspace(db)
    blob = db.get(Blob, internal_id("blob", check_id(key)))
    if blob is not None:
        blob.retain_until = None
    db.commit()
    collect_unused_files(db, Path(settings.document_storage_path))
    return Response(status_code=204)
