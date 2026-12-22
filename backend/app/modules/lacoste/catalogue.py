"""Convert workspace articles to the shared catalogue without losing cut-list fields."""

from datetime import UTC, date, datetime
from math import isfinite
import re
from uuid import UUID, uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import Article, ArticleRevision, Blob, Component, Document, Material
from app.modules.catalog.revisions import ensure_editable, initial_draft, validate_project
from app.modules.lacoste.contract import check_id, internal_id
from app.modules.lacoste.customers import validate_customer
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.routing_config import validate_templates

DIMENSIONS = {
    "cf": "final_length", "lf": "final_width", "ef": "final_thickness",
    "cc": "cut_length", "lc": "cut_width", "ec": "cut_thickness",
}
DETAIL_FIELDS = {
    "peca": "code", "obs": "notes", "programa": "cnc_program", "modulo": "cnc_module",
    "c1": "edge_c1", "c2": "edge_c2", "l1": "edge_l1", "l2": "edge_l2", "veio": "grain",
}
ATTACHMENT_FIELDS = ("desenhosGerais", "componentes")


def find_article(db: Session, external_id: str, *, lock: bool = False) -> Article | None:
    query = select(Article).where(Article.id == internal_id("article", external_id))
    return db.scalar(query.with_for_update() if lock else query)


def create_blob(db: Session, key: str) -> Blob:
    check_id(key)
    blob_id = internal_id("blob", key)
    blob = db.get(Blob, blob_id)
    if blob is None:
        blob = Blob(id=blob_id, lacoste_id=key)
        db.add(blob)
        db.flush()
    return blob


def _records(data: dict, field: str) -> list[dict]:
    value = data.get(field) or []
    if not isinstance(value, list) or not all(isinstance(item, dict) for item in value) or len(value) > 20000:
        raise AppError(status_code=422, code="invalid_article", message=f"Campo inválido no artigo: {field}.")
    return value


def _positive(value: object) -> int:
    try:
        number = float(str(value or "").replace(",", "."))
        if isfinite(number):
            return max(1, min(int(number), 2_147_483_647))
    except ValueError:
        pass
    return 1


def _date(value: object) -> date | None:
    for pattern in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(str(value)[:10], pattern).date()
        except ValueError:
            continue
    return None


def _date_text(value: date | None) -> str:
    return value.strftime("%d/%m/%Y") if value else ""


def _timestamp(value: object) -> datetime | None:
    try:
        result = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return result if result.tzinfo else result.replace(tzinfo=UTC)


def _step_list(value: object) -> list[str]:
    return [step for step in value if isinstance(step, str)] if isinstance(value, list) else []


def _piece_key(value: object) -> str:
    code = re.sub(r"^0?3\.4\s*[-_.]?\s*", "", str(value or "").upper())
    return re.sub(r"[^A-Z0-9]", "", re.sub(r"\.[A-Z0-9]{2,4}$", "", code))


def _project_components(db: Session, article: Article, rows: list[dict],
                        previous_ids: dict[str, UUID]) -> dict[str, list[UUID]]:
    materials = {}
    codes: dict[str, list[UUID]] = {}
    used_ids: set[UUID] = set()
    for position, row in enumerate(rows):
        material_name = str(row.get("placa") or row.get("grupo") or "Material por definir")[:140]
        if material_name not in materials:
            material_id = db.scalar(select(Material.id).where(Material.name == material_name))
            if material_id is None:
                material_id = uuid4()
                db.add(Material(
                    id=material_id, name=material_name,
                    cut_group=str(row.get("grupo") or material_name)[:180],
                    kind="Lacoste",
                ))
                db.flush()
            materials[material_name] = material_id

        external_id = str(row.get("uid") or f"r{position}")
        component_id = previous_ids.get(external_id) or internal_id("component", str(row.get("uid") or f"linha-{position}"))
        if component_id in used_ids:
            component_id = internal_id("component", f"{component_id}:{position}")
        used_ids.add(component_id)
        code = _piece_key(row.get("peca"))
        if code:
            codes.setdefault(code, []).append(component_id)
        detail = {
            field: str(row.get(key) or "")[:{"code": 80, "cnc_program": 100, "notes": 10000}.get(field, 32)]
            for key, field in DETAIL_FIELDS.items()
        }
        db.add(Component(
            id=component_id, article_id=article.id, material_id=materials[material_name], position=position,
            quantity=_positive(row.get("qtd")), cnc="x" in str(row.get("cnc") or "").lower(),
            steps=_step_list(row.get("processo")),
            **{field: _positive(row.get(key)) for key, field in DIMENSIONS.items()}, **detail,
        ))
    db.flush()
    return codes


def _replace_links(db: Session, article: Article, data: dict, codes: dict[str, list[UUID]]) -> None:
    seen: set[UUID] = set()
    for field in ATTACHMENT_FIELDS:
        for record in _records(data, field):
            key = check_id(record.get("id"))
            blob = create_blob(db, key)
            if blob.id in seen:
                raise AppError(status_code=422, code="duplicate_document", message="Desenho repetido no artigo.")
            seen.add(blob.id)
            kind = "component" if field == "componentes" else "general"
            hits = codes.get(_piece_key(record.get("peca") or record.get("nome")), [])
            component_id = hits[0] if kind == "component" and len(hits) == 1 else None
            media_type = blob.lacoste_mime
            if media_type is None:
                media_type = db.scalar(select(Document.media_type).where(Document.id == blob.id).limit(1))
            if media_type is None:
                media_type = "application/pdf" if record.get("tipo") == "pdf" else "image/png"
            blob.lacoste_mime = media_type
            blob.retain_until = None
            db.add(Document(
                id=blob.id, article_id=article.id, component_id=component_id,
                match_component_name=kind == "component" and (component_id is None or not record.get("peca")),
                kind=kind, position=len(seen)-1, media_type=media_type,
                name=str(record.get("nome") or "")[:180],
                lacoste_data={k: v for k, v in record.items() if k not in {"id", "nome", "tipo"}},
            ))


def write_article(db: Session, key: str, data: dict, *, replace: bool, restoring: bool = False,
                  actor_id: UUID | None = None) -> bool:
    article = find_article(db, key, lock=True)
    if article is not None and not replace:
        return False
    if article is not None:
        ensure_editable(db, article.id)
    project_id = data.get("projectId", article.project_id if article else None) or None
    if project_id is not None:
        project_id = check_id(project_id)
    if article is not None and article.project_id != project_id:
        raise AppError(status_code=409, code="article_scope_immutable", message="O âmbito do artigo não pode ser alterado.")
    validate_project(db, project_id)
    if project_id is not None and db.scalar(select(OperationalRecord.id).where(
        OperationalRecord.collection == "lojas", OperationalRecord.id != project_id,
        OperationalRecord.data.contains({"itens": [{"artigoId": key}]}),
    ).limit(1)) is not None:
        raise AppError(status_code=409, code="article_scope_conflict",
                       message="O artigo já está associado a outro projeto.")
    previous = (article.lacoste_data or {}) if article is not None else {}
    validate_templates(db, data, previous)
    validate_customer(db, data, previous.get("customerId"), restoring=restoring)
    previous_rows = previous.get("codigos", [])
    previous_ids = {
        str((previous_rows[row.position].get("uid") or f"r{row.position}")
            if row.position < len(previous_rows) else row.id): row.id
        for row in article.components
    } if article is not None else {}

    supplied_reference = str(data.get("ref") or "").strip()
    reference = supplied_reference or f"SEM-REF-{internal_id('article', key)}"
    reused = db.scalar(select(Article.id).where(
        Article.reference == reference[:64], Article.project_id == project_id,
    ))
    if reused is not None and (article is None or reused != article.id):
        raise AppError(status_code=409, code="article_reference_exists", message="Já existe um artigo com esta referência.")

    is_new = article is None
    if is_new:
        article = Article(id=internal_id("article", key), project_id=project_id)
        db.add(article)
        created = _timestamp(data.get("criadoEm"))
        if created:
            article.created_at = created
    article.lacoste_id = key
    article.lacoste_data = {
        field: value for field, value in data.items()
        if field not in {*ATTACHMENT_FIELDS, "id", "revisionStatus", "revisionCode", "approvedRevisionId"}
    }
    article.reference = reference[:64]
    article.name = str(data.get("nome") or "")[:180]
    article.category = str(data.get("categoria") or "")[:100]
    article.description = str(data.get("descricao") or "")
    article.dimensions = str(data.get("dimensoes") or "")[:120]
    article.furniture_quantity = _positive(data.get("qtdMoveis"))
    article.list_date = _date(data.get("dataLista"))
    article.revision = str(data.get("revisao") or "")[:32]
    article.updated_on = _date(data.get("atualizadoEm")) or datetime.now(UTC).date()
    article.assembly_steps = _step_list(data.get("processoArtigo"))

    if is_new:
        initial_draft(db, article, actor_id)
    elif article.revision.strip():
        draft = db.scalar(select(ArticleRevision).where(
            ArticleRevision.article_id == article.id, ArticleRevision.status == "draft"
        ))
        if draft and draft.revision_code != article.revision.strip():
            duplicate = db.scalar(select(ArticleRevision.id).where(
                ArticleRevision.article_id == article.id, ArticleRevision.revision_code == article.revision.strip()
            ))
            if duplicate is not None:
                raise AppError(status_code=409, code="revision_code_exists", message="O código da revisão já existe.")
            draft.revision_code = article.revision.strip()
    db.flush()
    db.execute(delete(Document).where(Document.article_id == article.id))
    db.execute(delete(Component).where(Component.article_id == article.id))
    codes = _project_components(db, article, _records(data, "codigos"), previous_ids)
    _replace_links(db, article, data, codes)
    db.flush()
    return True


def _native_cut_list(article: Article) -> list[dict]:
    result = []
    for component in article.components:
        result.append({
            "uid": str(component.id), "placa": component.material.name,
            "grupo": component.material.cut_group, "qtd": component.quantity,
            "processo": component.steps, "cnc": "X" if component.cnc else "",
            **{key: getattr(component, field) for key, field in (DIMENSIONS | DETAIL_FIELDS).items()},
        })
    return result


def exchange_article(article: Article, blobs: dict[UUID, Blob]) -> dict:
    data = dict(article.lacoste_data or {})
    defaults = {
        "qtdMoveis": article.furniture_quantity, "dataLista": _date_text(article.list_date),
        "revisao": article.revision, "processoArtigo": article.assembly_steps,
        "criadoEm": article.created_at.isoformat(),
        "atualizadoEm": f"{article.updated_on.isoformat()}T00:00:00+00:00",
    }
    for key, value in defaults.items():
        data.setdefault(key, value)
    data.update(
        ref=data.get("ref", article.reference) if article.reference.startswith("SEM-REF-") else article.reference,
        nome=article.name, categoria=article.category, descricao=article.description, dimensoes=article.dimensions,
    )
    if article.project_id is not None:
        data["projectId"] = article.project_id
    else:
        data.pop("projectId", None)
    data["revisao"] = article.revision
    if "codigos" not in data:
        data["codigos"] = _native_cut_list(article)
    components = {component.id: component.code for component in article.components}
    data.update(desenhosGerais=[], componentes=[])
    for doc in article.documents:
        blob = blobs.get(doc.id)
        link = {
            **(doc.lacoste_data or {}), "id": blob.lacoste_id if blob and blob.lacoste_id else str(doc.id),
            "nome": doc.name, "tipo": "pdf" if doc.media_type == "application/pdf" else "img",
        }
        if doc.lacoste_data is None:
            if blob and blob.original_name:
                link["ficheiro"] = blob.original_name
            if blob and blob.size_bytes is not None:
                link["tamanho"] = blob.size_bytes
            if doc.component_id in components and not doc.match_component_name:
                link["peca"] = components[doc.component_id]
        if doc.kind == "component":
            data["componentes"].append(link)
        else:
            data["desenhosGerais"].append(link)
    return data
