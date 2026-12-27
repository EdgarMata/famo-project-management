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
from app.modules.catalog import bom
from app.modules.catalog.models import ArticleRevision, Blob, Document, LegacyArticleSnapshot, RevisionDocument
from app.modules.catalog.schemas import RevisionRead
from app.modules.catalog.storage import MAX_DRAWING_BYTES, collect_unused_files, drawing_media_type, historic_document, write_asset
from app.modules.identity.dependencies import (
    get_access, get_app_settings, get_current_user, require_csrf, require_customer_manager,
    require_project_type_manager, require_superadmin,
)
from app.modules.identity.models import UserAccount
from app.modules.identity.permissions import Access, forbidden
from app.modules.lacoste import service
from app.modules.lacoste.customers import CustomerUpdate, customer_snapshot, save_customers
from app.modules.lacoste.project_types import ProjectTypeUpdate, save_types, type_snapshot
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.catalogue import create_blob
from app.modules.lacoste.shipping import register_mapped_shipment
from app.modules.lacoste.contract import Collection, ImportInput, ProfileInput, RecordInput, check_id, internal_id

router = APIRouter(prefix="/lacoste", tags=["Lacoste"], dependencies=[Depends(get_current_user)])
backup_only = [Depends(require_superadmin), Depends(require_csrf)]


def require_drawing_manager(access: Access = Depends(get_access)) -> Access:
    if not (access.global_action("drawings.manage") or access.global_action("technical.edit")):
        raise forbidden()
    return access


def require_legacy_read(access: Access = Depends(get_access)) -> Access:
    if not any(access.global_action(a) for a in ("work.read", "library.read", "fabrico.read", "production.read")):
        raise forbidden()
    return access


def protect_scoped_records(db: Session, access: Access, records: list[RecordInput]) -> None:
    for record in records:
        if record.collection in {"picagens", "envios"}:
            previous = db.get(OperationalRecord, (record.collection, record.id))
            candidates = [data for data in (record.data, previous.data if previous else {}) if data]
            for data in candidates:
                project = data.get("lojaId")
                if not isinstance(project, str):
                    continue
                shop = db.get(OperationalRecord, ("lojas", project))
                if project in access.poles or (shop and shop.data.get("estado") == "Em produção"):
                    raise forbidden()
                sector = data.get("setor")
                if record.collection == "picagens" and isinstance(sector, str) and sector in access.routing.operations:
                    item = data.get("itemUid")
                    if not isinstance(item, str) or not access.routing.pole_for(project, item, sector):
                        raise forbidden()


@router.get("/snapshot")
def read_snapshot(request: Request, db: Session = Depends(get_db_session),
                  access: Access = Depends(require_legacy_read)) -> Response:
    data = service.snapshot(db)
    data["project_poles"] = access.poles
    data["project_types"] = type_snapshot(db)["types"]
    data["customers"] = customer_snapshot(db)["customers"]
    data["routing"] = access.routing.settings
    data["operation_poles"] = access.routing.assignments
    if not access.global_action("drawings.read"):
        for record in data["collections"]["artigos"]:
            record["data"].pop("desenhosGerais", None)
            record["data"].pop("componentes", None)
        for article in data["revision_articles"].values():
            article.pop("desenhosGerais", None)
            article.pop("componentes", None)
    body = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    etag = '"' + sha256(body).hexdigest() + '"'
    headers = {"Cache-Control": "private, no-store", "ETag": etag}
    if request.headers.get("If-None-Match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(body, media_type="application/json", headers=headers)


@router.get("/backup/snapshot", dependencies=[Depends(require_superadmin)])
def backup_snapshot(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    snapshot = service.snapshot(db)
    lines = bom.grouped_lines(db)
    return snapshot | {
        "project_type_settings": type_snapshot(db),
        "customer_settings": customer_snapshot(db),
        "revisions": [RevisionRead.model_validate(row).model_dump(mode="json")
                      | {"bom_version": row.bom_version, "bom_lines": lines.get(row.id, [])}
                      for row in db.scalars(select(ArticleRevision))],
        "legacy_snapshots": [{"id": row.id, "article_id": row.article_id, "snapshot": row.snapshot}
                             for row in db.scalars(select(LegacyArticleSnapshot).where(
                                 LegacyArticleSnapshot.id.in_(list(snapshot["revision_articles"]))
                             ))],
    }


@router.get("/project-types", dependencies=[Depends(require_project_type_manager)])
def get_project_types(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return type_snapshot(db)


@router.put("/project-types", dependencies=[Depends(require_csrf), Depends(require_project_type_manager)])
def update_project_types(payload: ProjectTypeUpdate, response: Response,
                         db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    service.lock_workspace(db)
    return save_types(db, payload)


@router.get("/customers", dependencies=[Depends(require_customer_manager)])
def get_customers(response: Response, db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    return customer_snapshot(db)


@router.put("/customers", dependencies=[Depends(require_csrf), Depends(require_customer_manager)])
def update_customers(payload: CustomerUpdate, response: Response,
                     db: Session = Depends(get_db_session)) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    service.lock_workspace(db)
    return save_customers(db, payload)


@router.get("/cut-export")
def authorize_cut_export(access: Access = Depends(get_access)) -> Response:
    if not access.global_action("work.read") or not access.any_action("cut.export"):
        raise forbidden()
    return Response(status_code=204, headers={"Cache-Control": "private, no-store"})


@router.post("/profiles", dependencies=[Depends(require_legacy_read)])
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


def _check_shop_write(db: Session, access: Access, key: str, data: dict) -> None:
    existing = db.get(OperationalRecord, ("lojas", check_id(key)))
    if existing is None:
        if not access.global_action("projects.edit"):
            raise forbidden()
        return
    prev = existing.data or {}
    if prev.get("estado") != data.get("estado") and not (
        access.global_action("projects.state")
        or access.scoped("projects.state", key, pole=access.poles.get(key))
        or access.global_action("projects.edit")
    ):
        raise forbidden()
    if (prev.get("zonas") or []) != (data.get("zonas") or []) and not (
        access.global_action("projects.zones") or access.global_action("projects.edit")
    ):
        raise forbidden()
    if ((prev.get("itens") or []) != (data.get("itens") or [])
            or (prev.get("emFalta") or []) != (data.get("emFalta") or [])) and not (
        access.global_action("projects.items") or access.global_action("projects.edit")
    ):
        raise forbidden()
    meta_keys = (set(prev.keys()) | set(data.keys())) - {"estado", "zonas", "itens", "emFalta", "atualizadoEm"}
    if any(prev.get(field) != data.get(field) for field in meta_keys) and not access.global_action("projects.edit"):
        raise forbidden()


@router.put("/docs/{collection}/{key}", status_code=204, dependencies=[Depends(require_csrf)])
def save_record(collection: Collection, key: str, data: dict, require_project_type: bool = False,
                db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings),
                access: Access = Depends(get_access)) -> Response:
    if collection == "picagens":
        if not access.global_action("marks.record") or not access.user.is_superadmin:
            raise forbidden()
    elif collection == "envios":
        action = "shipments.annul" if data.get("tipo") == "anulacao" else "shipments.record"
        if not access.any_action(action):
            raise forbidden()
    elif collection == "artigos":
        if not any(access.global_action(a) for a in ("technical.edit", "library.bom", "library.import", "drawings.manage")):
            raise forbidden()
    else:
        if not (
            access.any_action("projects.state")
            or any(access.global_action(a) for a in ("projects.edit", "projects.zones", "projects.items"))
        ):
            raise forbidden()
    service.lock_workspace(db)
    if collection == "lojas":
        _check_shop_write(db, access, key, data)
    record = RecordInput(collection=collection, id=key, data=data)
    project = data.get("lojaId")
    shop = db.get(OperationalRecord, ("lojas", project)) if isinstance(project, str) else None
    if collection == "envios" and (not access.user.is_superadmin or (
        shop and (project in access.poles or shop.data.get("estado") == "Em produção")
    )):
        register_mapped_shipment(db, access, record)
    else:
        protect_scoped_records(db, access, [record])
        service.import_records(db, ImportInput(records=[record], replace=True), Path(settings.document_storage_path),
                               require_project_type=require_project_type, restoring=False, actor_id=access.user.id)
    return Response(status_code=204)


@router.delete("/docs/{collection}/{key}", status_code=204, dependencies=[Depends(require_csrf)])
def remove_record(collection: Collection, key: str,
                  db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings),
                  access: Access = Depends(get_access)) -> Response:
    if collection == "lojas":
        if not access.global_action("projects.delete"):
            raise forbidden()
    elif collection == "artigos":
        if not access.global_action("technical.edit"):
            raise forbidden()
    else:
        if not access.user.is_superadmin:
            raise forbidden()
    service.lock_workspace(db)
    if collection == "lojas" and (key in access.poles or key in access.routing.assignments):
        raise forbidden()
    protect_scoped_records(db, access, [RecordInput(collection=collection, id=key, data={})])
    service.delete_record(db, collection, check_id(key), Path(settings.document_storage_path))
    return Response(status_code=204)


@router.post("/import/docs", dependencies=backup_only)
def import_docs(payload: ImportInput, db: Session = Depends(get_db_session),
                settings: Settings = Depends(get_app_settings),
                user: UserAccount = Depends(require_superadmin)) -> dict:
    return service.import_records(db, payload, Path(settings.document_storage_path), actor_id=user.id)


@router.get("/assets", dependencies=[Depends(require_superadmin)])
def list_assets(db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings)) -> list[dict]:
    root = Path(settings.document_storage_path)
    return [
        {"id": blob.lacoste_id or str(blob.id), "name": blob.original_name, "size": blob.size_bytes,
         "mime": blob.lacoste_mime}
        for blob in db.scalars(select(Blob).order_by(Blob.id))
        if (file := root / str(blob.id)).is_file()
    ]


def _store_upload(db: Session, root: Path, key: str, filename: str, content: bytes, backup: bool) -> dict:
    mime = drawing_media_type(content)
    service.lock_workspace(db)
    blob = create_blob(db, key)
    target = root / str(blob.id)
    if db.scalar(select(historic_document(blob.id))):
        missing_placeholder = backup and blob.size_bytes is None and not target.exists()
        approved_document = select(RevisionDocument.blob_id).where(RevisionDocument.blob_id == blob.id).exists()
        if not missing_placeholder or db.scalar(select(approved_document)):
            raise AppError(
                status_code=409, code="revision_document_immutable",
                message="O desenho está preservado no histórico e não pode ser substituído.",
            )
    # A staged upload can temporarily have no article. Do not collect it before linking.
    blob.retain_until = datetime.now(UTC) + timedelta(hours=1)
    blob.lacoste_mime = mime
    blob.original_name = filename
    blob.size_bytes = len(content)
    db.execute(update(Document).where(Document.id == blob.id).values(media_type=mime))
    db.flush()
    try:
        write_asset(target, content)
    except OSError as error:
        raise AppError(status_code=507, code="quota_or_state", message="armazenamento cheio") from error
    db.commit()
    return {"id": key, "sizeBytes": len(content), "mime": mime}


@router.put("/backup/assets/{key}", dependencies=backup_only)
@router.put("/assets/{key}", dependencies=[Depends(require_drawing_manager), Depends(require_csrf)])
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
    backup = "/backup/assets/" in request.url.path
    return await run_in_threadpool(_store_upload, db, Path(settings.document_storage_path), key, filename, bytes(data), backup)


@router.get("/assets/{key}")
def read_asset(key: str, db: Session = Depends(get_db_session), settings: Settings = Depends(get_app_settings),
               access: Access = Depends(get_access)) -> FileResponse:
    return asset_response(key, db, settings, access)


@router.get("/backup/assets/{key}", dependencies=[Depends(require_superadmin)])
def read_backup_asset(key: str, db: Session = Depends(get_db_session),
                      settings: Settings = Depends(get_app_settings)) -> FileResponse:
    return asset_response(key, db, settings)


def asset_response(key: str, db: Session, settings: Settings, access: Access | None = None) -> FileResponse:
    asset_id = internal_id("blob", check_id(key))
    blob = db.scalar(select(Blob).where(Blob.id == asset_id).with_for_update(read=True))
    file = Path(settings.document_storage_path) / str(asset_id)
    if blob is None or not file.is_file():
        raise AppError(status_code=404, code="document_not_found", message="Desenho não encontrado.")
    if access is not None and not access.global_action("drawings.read") and not any(
        access.drawing_allowed(document) for document in db.scalars(select(Document).where(Document.id == asset_id))
    ):
        raise forbidden()
    mime = blob.lacoste_mime or db.scalar(select(Document.media_type).where(Document.id == asset_id).limit(1))
    return FileResponse(
        file, media_type=mime or "application/octet-stream", filename=blob.original_name,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/assets/{key}", status_code=204, dependencies=[Depends(require_drawing_manager), Depends(require_csrf)])
def remove_asset(key: str, db: Session = Depends(get_db_session),
                 settings: Settings = Depends(get_app_settings)) -> Response:
    service.lock_workspace(db)
    blob = db.get(Blob, internal_id("blob", check_id(key)))
    if blob is not None:
        blob.retain_until = None
    db.commit()
    collect_unused_files(db, Path(settings.document_storage_path))
    return Response(status_code=204)
