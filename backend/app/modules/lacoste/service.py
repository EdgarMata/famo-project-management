"""Apply operational edits and imports inside one PostgreSQL transaction."""

import logging
from math import isfinite
from pathlib import Path
from uuid import UUID

from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog import bom
from app.modules.catalog.models import Article, ArticleRevision, Blob, LegacyArticleSnapshot, LegacySnapshotDocument, RevisionDocument
from app.modules.catalog.revisions import capture_legacy_article, ensure_deletable, historical_article
from app.modules.catalog.schemas import ArticleRead
from app.modules.catalog.service import article_query, find_article as find_native_article
from app.modules.catalog.storage import collect_unused_files
from app.modules.identity.models import UserAccount
from app.modules.lacoste.catalogue import create_blob, exchange_article, find_article, write_article
from app.modules.lacoste.contract import COLLECTIONS, ImportInput, LegacySnapshotBackup, RecordInput, RevisionBackup, check_id, internal_id
from app.modules.lacoste.customers import restore_customers, validate_customer, validate_project_zones
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.project_types import restore_types, validate_project_type

logger = logging.getLogger("app.lacoste")


def lock_workspace(db: Session, *, shared: bool = False) -> None:
    statement = "SELECT pg_advisory_xact_lock_shared(16001204)" if shared else "SELECT pg_advisory_xact_lock(16001204)"
    db.execute(text(statement))


def snapshot(db: Session) -> dict:
    lock_workspace(db, shared=True)
    collections: dict[str, list[dict]] = {collection: [] for collection in COLLECTIONS}
    blobs = {blob.id: blob for blob in db.scalars(select(Blob))}
    active_revisions = {}
    approved_revisions = {}
    for revision in db.scalars(select(ArticleRevision).where(ArticleRevision.status.in_(("draft", "approved")))):
        if revision.status == "approved":
            approved_revisions[revision.article_id] = str(revision.id)
        if revision.article_id not in active_revisions or revision.status == "draft":
            active_revisions[revision.article_id] = revision
    for article in db.scalars(article_query().order_by(Article.reference)):
        data = exchange_article(article, blobs)
        if revision := active_revisions.get(article.id):
            data.update(revisionStatus=revision.status, revisionCode=revision.revision_code)
        if article.id in approved_revisions:
            data["approvedRevisionId"] = approved_revisions[article.id]
        collections["artigos"].append({
            "id": article.lacoste_id or str(article.id),
            "data": data,
        })
    revision_articles = {}
    for record in db.scalars(select(OperationalRecord).order_by(OperationalRecord.collection, OperationalRecord.id)):
        collections[record.collection].append({"id": record.id, "data": record.data})
        if record.collection == "lojas":
            for item in _records(record.data, "itens"):
                key = item.get("revisionId") or item.get("legacySnapshotId")
                if key is not None and key not in revision_articles:
                    revision_articles[key] = dict(historical_article(db, item)["workspace"])
    return {"collections": collections, "revision_articles": revision_articles}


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


def _validate_project_revisions(db: Session, record: RecordInput) -> None:
    if record.collection != "lojas":
        return
    for row in _records(record.data, "itens"):
        historical_article(db, row)


def _write(db: Session, record: RecordInput, *, replace: bool, require_project_type: bool, restoring: bool,
           actor_id: UUID | None) -> bool:
    _validate_tree(record.data)
    collection, key, data = record.collection, record.id, record.data
    if collection == "artigos":
        return write_article(db, key, data, replace=replace, restoring=restoring, actor_id=actor_id)
    if collection == "lojas":
        for row in _records(data, "itens"):
            check_id(row.get("uid"))
            article_key = check_id(row.get("artigoId"))
            article = find_article(db, article_key)
            if article is not None and article.project_id not in (None, key):
                raise AppError(status_code=422, code="article_scope_conflict",
                               message="Um artigo específico não pode ser associado a outro projeto.")
    else:
        for field in ("lojaId", "artigoId", "itemUid"):
            check_id(data.get(field))
    stored = db.get(OperationalRecord, (collection, key))
    if stored is not None and not replace:
        return False
    if collection == "lojas":
        previous_items = {row.get("uid"): row for row in _records(stored.data, "itens")} if stored else {}
        for row in _records(data, "itens"):
            previous = previous_items.get(row.get("uid"))
            if previous is not None:
                if (row.get("revisionId") != previous.get("revisionId")
                        or row.get("artigoId") != previous.get("artigoId")
                        or row.get("legacySnapshotId", previous.get("legacySnapshotId")) != previous.get("legacySnapshotId")):
                    raise AppError(status_code=409, code="project_revision_immutable",
                                   message="O artigo e a versão técnica associados à linha não podem ser alterados.")
                if previous.get("legacySnapshotId"):
                    row["legacySnapshotId"] = previous["legacySnapshotId"]
                continue

            if not restoring:
                if row.get("legacySnapshotId") is not None:
                    raise AppError(status_code=422, code="invalid_project_revision",
                                   message="Uma nova linha não pode escolher uma versão técnica histórica.")
                article_id = internal_id("article", check_id(row.get("artigoId")))
                approved = db.scalar(select(ArticleRevision).where(
                    ArticleRevision.article_id == article_id, ArticleRevision.status == "approved",
                ))
                requested = row.get("revisionId")
                if requested is not None and (approved is None or requested != str(approved.id)):
                    raise AppError(status_code=422, code="invalid_project_revision",
                                   message="Só é possível associar a revisão aprovada atual.")
                if approved is not None:
                    row["revisionId"] = str(approved.id)
                if approved is None:
                    article = find_article(db, check_id(row.get("artigoId")))
                    if article is not None:
                        row["legacySnapshotId"] = str(capture_legacy_article(db, article))
        validate_project_type(db, data, stored, require_type=require_project_type, restoring=restoring)
        validate_customer(db, data, stored.data.get("customerId") if stored else None, restoring=restoring)
        validate_project_zones(data)
    if stored is not None:
        stored.data = data
    else:
        db.add(OperationalRecord(collection=collection, id=key, data=data))
    db.flush()
    return True


def _validate_revision_backup(db: Session, request: ImportInput) -> dict[UUID, list[RevisionBackup]]:
    if request.revisions is None:
        return {}
    article_ids = {internal_id("article", record.id) for record in request.records if record.collection == "artigos"}
    grouped: dict[UUID, list[RevisionBackup]] = {article_id: [] for article_id in article_ids}
    seen: set[UUID] = set()
    actors: set[UUID] = set()
    for row in request.revisions:
        if row.article_id not in grouped or row.id in seen:
            raise AppError(status_code=422, code="invalid_revision_backup", message="Revisões inválidas na cópia.")
        seen.add(row.id)
        grouped[row.article_id].append(row)
        actors.update(actor for actor in (row.created_by, row.approved_by) if actor is not None)
    if actors - set(db.scalars(select(UserAccount.id).where(UserAccount.id.in_(actors)))):
        raise AppError(status_code=409, code="revision_actor_missing",
                       message="A cópia contém autores de revisões que não existem neste ambiente.")
    for article_id, rows in grouped.items():
        if not rows:
            raise AppError(status_code=422, code="invalid_revision_backup", message="Falta o histórico de um artigo.")
        existing = db.get(Article, article_id)
        if existing is not None:
            if request.replace:
                raise AppError(status_code=409, code="revision_restore_conflict",
                               message="Não é possível substituir um artigo com histórico de revisões.")
            continue
        by_id = {row.id: row for row in rows}
        roots = [row for row in rows if row.supersedes_id is None]
        if (len(roots) != 1 or len({row.revision_code for row in rows}) != len(rows)
                or sum(row.status == "draft" for row in rows) > 1
                or sum(row.status == "approved" for row in rows) > 1):
            raise AppError(status_code=422, code="invalid_revision_backup", message="Histórico de revisões inválido.")
        for row in rows:
            if row.supersedes_id is not None and row.supersedes_id not in by_id:
                raise AppError(status_code=422, code="invalid_revision_backup", message="Revisão anterior em falta.")
            if row.status == "draft":
                valid = row.snapshot is None and row.approved_by is None and row.approved_at is None
            else:
                snapshot = row.snapshot
                valid = False
                if snapshot is not None and row.approved_by is not None and row.approved_at is not None:
                    try:
                        snapshot_article = ArticleRead.model_validate(snapshot.get("article"))
                        valid = snapshot_article.id == article_id and isinstance(snapshot.get("workspace"), dict)
                    except ValueError:
                        valid = False
            if not valid:
                raise AppError(status_code=422, code="invalid_revision_backup", message="Conteúdo da revisão inválido.")
        children = {row.supersedes_id for row in rows if row.supersedes_id is not None}
        if len(children) != len(rows) - 1:
            raise AppError(status_code=422, code="invalid_revision_backup", message="A cadeia de revisões é inválida.")
        leaf = next((row for row in rows if row.id not in children), None)
        visited: set[UUID] = set()
        cursor = leaf
        while cursor is not None and cursor.id not in visited:
            visited.add(cursor.id)
            cursor = by_id.get(cursor.supersedes_id) if cursor.supersedes_id else None
        if len(visited) != len(rows) or leaf is None or leaf.status not in {"draft", "approved"}:
            raise AppError(status_code=422, code="invalid_revision_backup", message="A cadeia de revisões é inválida.")
        expected_approved = leaf.supersedes_id if leaf.status == "draft" else leaf.id
        if any(row.status != (
            "draft" if row.id == leaf.id and leaf.status == "draft"
            else "approved" if row.id == expected_approved else "obsolete"
        ) for row in rows):
            raise AppError(status_code=422, code="invalid_revision_backup", message="Estados das revisões inválidos.")
    return grouped


def _restore_revisions(db: Session, grouped: dict[UUID, list[RevisionBackup]], new_ids: set[UUID], root: Path) -> None:
    for article_id in new_ids:
        rows = grouped[article_id]
        db.execute(delete(ArticleRevision).where(ArticleRevision.article_id == article_id))
        pending = {row.id: row for row in rows}
        inserted: set[UUID] = set()
        while pending:
            row = next(item for item in pending.values() if item.supersedes_id is None or item.supersedes_id in inserted)
            db.add(ArticleRevision(**row.model_dump(exclude={"bom_lines"})))
            db.flush()
            if row.snapshot is not None:
                for doc in ArticleRead.model_validate(row.snapshot["article"]).documents:
                    if db.get(Blob, doc.id) is None or not (root / str(doc.id)).is_file():
                        raise AppError(status_code=409, code="revision_document_missing",
                                       message="Falta um desenho de uma revisão na cópia.")
                    db.add(RevisionDocument(revision_id=row.id, blob_id=doc.id))
            inserted.add(row.id)
            del pending[row.id]
        db.flush()
        current = next((row for row in rows if row.status == "approved"), None)
        if current and current.snapshot is not None and not any(row.status == "draft" for row in rows):
            db.expire_all()
            restored = ArticleRead.model_validate(find_native_article(db, article_id)).model_dump(mode="json")
            if restored != current.snapshot["article"]:
                raise AppError(status_code=409, code="revision_restore_mismatch",
                               message="O artigo não corresponde à revisão aprovada na cópia.")

    # Cross-article links can only be checked once all revision identities exist.
    restored_boms = [row for key in new_ids for row in grouped[key] if row.bom_lines]
    links = {line.child_revision_id for row in restored_boms for line in row.bom_lines if line.child_revision_id}
    if links - set(db.scalars(select(ArticleRevision.id).where(ArticleRevision.id.in_(links)))):
        raise bom.invalid("A cópia tem ligações a revisões inexistentes.")
    for row in restored_boms:
        bom.validate_tree(row.bom_lines)
        bom.insert_lines(db, row.id, row.bom_lines)
    db.flush()
    for row in restored_boms:
        bom.resolve(db, db.get(ArticleRevision, row.id), row.bom_lines)


def _restore_legacy_snapshots(db: Session, rows: list[LegacySnapshotBackup]) -> None:
    seen: set[UUID] = set()
    for row in rows:
        try:
            article = ArticleRead.model_validate(row.snapshot.get("article"))
            workspace = row.snapshot.get("workspace")
            valid = article.id == row.article_id and isinstance(workspace, dict)
        except ValueError:
            valid = False
        if not valid or row.id in seen:
            raise AppError(status_code=422, code="invalid_legacy_snapshot", message="Versão técnica histórica inválida.")
        _validate_tree(row.snapshot)
        seen.add(row.id)
        existing = db.get(LegacyArticleSnapshot, row.id)
        if existing is not None:
            if existing.article_id != row.article_id or existing.snapshot != row.snapshot:
                raise AppError(status_code=409, code="legacy_snapshot_conflict",
                               message="A versão técnica histórica já existe com outro conteúdo.")
            continue
        db.add(LegacyArticleSnapshot(**row.model_dump()))
        db.flush()
        document_keys = {
            internal_id("blob", check_id(document.get("id"))): document["id"]
            for field in ("desenhosGerais", "componentes")
            for document in _records(workspace, field)
        }
        for doc in article.documents:
            blob = db.get(Blob, doc.id) or create_blob(db, document_keys.get(doc.id, str(doc.id)))
            db.add(LegacySnapshotDocument(snapshot_id=row.id, blob_id=blob.id))
    db.flush()


def _capture_restored_work(db: Session, projects: dict[str, set[str]], imported_articles: set[str]) -> None:
    captured = {}
    for project_id, previous_items in projects.items():
        project = db.get(OperationalRecord, ("lojas", project_id))
        original = _records(project.data, "itens")
        items = []
        for item in original:
            article_key = item["artigoId"]
            if (item["uid"] not in previous_items and item.get("revisionId") is None
                    and item.get("legacySnapshotId") is None and article_key in imported_articles):
                if article_key not in captured:
                    captured[article_key] = str(capture_legacy_article(db, find_article(db, article_key)))
                item = {**item, "legacySnapshotId": captured[article_key]}
            items.append(item)
        if items != original:
            project.data = {**project.data, "itens": items}


def import_records(db: Session, request: ImportInput, root: Path, *,
                   require_project_type: bool = False, restoring: bool = True,
                   actor_id: UUID | None = None) -> dict:
    lock_workspace(db)
    keys = {(record.collection, record.id) for record in request.records}
    if len(keys) != len(request.records):
        raise AppError(status_code=422, code="duplicate_record", message="A cópia tem registos repetidos.")
    written = 0
    try:
        grouped = _validate_revision_backup(db, request)
        new_ids = {article_id for article_id in grouped if db.get(Article, article_id) is None}
        if request.project_type_settings is not None:
            restore_types(db, request.project_type_settings, request.replace)
        if request.customer_settings is not None:
            restore_customers(db, request.customer_settings, request.replace)
        if request.legacy_snapshots is not None:
            _restore_legacy_snapshots(db, request.legacy_snapshots)
        imported_articles: set[str] = set()
        imported_projects: dict[str, set[str]] = {}
        for record in sorted(request.records, key=lambda row: row.collection != "lojas"):
            previous_items = set()
            if restoring and record.collection == "lojas":
                previous = db.get(OperationalRecord, ("lojas", record.id))
                if previous is not None:
                    previous_items = {item["uid"] for item in _records(previous.data, "itens")}
            if _write(db, record, replace=request.replace, require_project_type=require_project_type,
                      restoring=restoring, actor_id=actor_id):
                written += 1
                if restoring and record.collection == "lojas":
                    imported_projects[record.id] = previous_items
                elif restoring and record.collection == "artigos":
                    imported_articles.add(record.id)
        if request.revisions is not None:
            _restore_revisions(db, grouped, new_ids, root)
        _capture_restored_work(db, imported_projects, imported_articles)
        for record in request.records:
            _validate_project_revisions(db, record)
        db.commit()
    except IntegrityError as error:
        db.rollback()
        logger.warning(
            "Conflito de integridade ao importar dados: %s",
            getattr(getattr(error.orig, "diag", None), "constraint_name", "desconhecido"),
        )
        raise AppError(status_code=409, code="write_conflict", message="O registo já existe ou foi alterado noutra janela.") from error
    if written and any(record.collection == "artigos" for record in request.records):
        collect_unused_files(db, root)
    return {"written": written, "skipped": len(request.records) - written}


def delete_record(db: Session, collection: str, key: str, root: Path) -> None:
    lock_workspace(db)
    if collection == "artigos":
        row = find_article(db, key, lock=True)
        if row is not None:
            ensure_deletable(db, row.id)
    else:
        row = db.get(OperationalRecord, (collection, key))
        if collection == "lojas" and db.scalar(select(Article.id).where(Article.project_id == key).limit(1)):
            raise AppError(status_code=409, code="project_has_articles", message="O projeto tem artigos específicos.")
    if row is not None:
        db.delete(row)
    db.commit()
    if collection == "artigos":
        collect_unused_files(db, root)
