"""Apply operational edits and imports inside one PostgreSQL transaction."""

from math import isfinite
from pathlib import Path

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import Article, Blob
from app.modules.catalog.service import article_query
from app.modules.catalog.storage import collect_unused_files
from app.modules.lacoste.catalogue import exchange_article, find_article, write_article
from app.modules.lacoste.contract import COLLECTIONS, ImportInput, RecordInput, check_id
from app.modules.lacoste.customers import restore_customers, validate_customer, validate_project_zones
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.project_types import restore_types, validate_project_type


def lock_workspace(db: Session) -> None:
    db.execute(text("SELECT pg_advisory_xact_lock(16001204)"))


def snapshot(db: Session) -> dict:
    db.execute(text("SELECT pg_advisory_xact_lock_shared(16001204)"))
    collections: dict[str, list[dict]] = {collection: [] for collection in COLLECTIONS}
    blobs = {blob.id: blob for blob in db.scalars(select(Blob))}
    for article in db.scalars(article_query().order_by(Article.reference)):
        collections["artigos"].append({
            "id": article.lacoste_id or str(article.id),
            "data": exchange_article(article, blobs),
        })
    for record in db.scalars(select(OperationalRecord).order_by(OperationalRecord.collection, OperationalRecord.id)):
        collections[record.collection].append({"id": record.id, "data": record.data})
    return {"collections": collections}


def _validate_tree(value: object, depth: int = 0) -> None:
    if depth > 30:
        raise AppError(status_code=422, code="invalid_data", message="Nível de dados inválido.")
    if isinstance(value, dict):
        for key, child in value.items():
            if key in {"__proto__", "constructor", "prototype"}:
                raise AppError(status_code=422, code="invalid_data", message="Chave de dados inválida.")
            _validate_tree(child, depth + 1)
    elif isinstance(value, list):
        if len(value) > 20000:
            raise AppError(status_code=422, code="invalid_data", message="A lista excede o limite.")
        for child in value:
            _validate_tree(child, depth + 1)
    elif isinstance(value, float) and not isfinite(value):
        raise AppError(status_code=422, code="invalid_data", message="Valor numérico inválido.")


def _records(data: dict, key: str) -> list:
    rows = data.get(key, [])
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise AppError(status_code=422, code="invalid_data", message=f"Lista inválida: {key}.")
    return rows


def _write(db: Session, record: RecordInput, *, replace: bool, require_project_type: bool, restoring: bool) -> bool:
    _validate_tree(record.data)
    collection, key, data = record.collection, record.id, record.data
    if collection == "artigos":
        return write_article(db, key, data, replace=replace, restoring=restoring)
    if collection == "lojas":
        for row in _records(data, "itens"):
            check_id(row.get("uid"))
            check_id(row.get("artigoId"))
    else:
        for field in ("lojaId", "artigoId", "itemUid"):
            check_id(data.get(field))
    stored = db.get(OperationalRecord, (collection, key))
    if stored is not None and not replace:
        return False
    if collection == "lojas":
        validate_project_type(db, data, stored, require_type=require_project_type, restoring=restoring)
        validate_customer(db, data, stored.data.get("customerId") if stored else None, restoring=restoring)
        validate_project_zones(data)
    if stored is not None:
        stored.data = data
    else:
        db.add(OperationalRecord(collection=collection, id=key, data=data))
    db.flush()
    return True


def import_records(db: Session, request: ImportInput, root: Path, *,
                   require_project_type: bool = False, restoring: bool = True) -> dict:
    lock_workspace(db)
    keys = {(record.collection, record.id) for record in request.records}
    if len(keys) != len(request.records):
        raise AppError(status_code=422, code="duplicate_record", message="A cópia tem registos repetidos.")
    written = 0
    try:
        if request.project_type_settings is not None:
            restore_types(db, request.project_type_settings, request.replace)
        if request.customer_settings is not None:
            restore_customers(db, request.customer_settings, request.replace)
        for record in request.records:
            written += _write(db, record, replace=request.replace, require_project_type=require_project_type,
                              restoring=restoring)
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise AppError(status_code=409, code="write_conflict", message="O registo já existe ou foi alterado noutra janela.") from error
    if written and any(record.collection == "artigos" for record in request.records):
        collect_unused_files(db, root)
    return {"written": written, "skipped": len(request.records) - written}


def delete_record(db: Session, collection: str, key: str, root: Path) -> None:
    lock_workspace(db)
    if collection == "artigos":
        row = find_article(db, key, lock=True)
    else:
        row = db.get(OperationalRecord, (collection, key))
    if row is not None:
        db.delete(row)
    db.commit()
    if collection == "artigos":
        collect_unused_files(db, root)
