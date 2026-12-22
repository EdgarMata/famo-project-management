"""Scoped views and audited production marks for the current Lacoste operation model."""

from collections import Counter
import csv
from decimal import Decimal, InvalidOperation
from datetime import UTC, datetime
from io import StringIO
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import ForeignKey, String, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.errors import AppError
from app.db.base import Base
from app.db.session import get_db_session
from app.modules.catalog.revisions import historical_article
from app.modules.catalog.schemas import ArticleRead
from app.modules.identity.dependencies import get_access, require_csrf
from app.modules.identity.permissions import ASSIGN_OPERATION_POLE, RECORD_ALL_MARKS, Access, forbidden, shop_items
from app.modules.lacoste.contract import check_id, internal_id
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.customers import customer_snapshot
from app.modules.lacoste.project_types import type_snapshot
from app.modules.lacoste.service import lock_workspace
from app.modules.lacoste.routing_config import OperationPole

router = APIRouter(prefix="/pilot", tags=["pilot permissions"])
PRIVATE = {"Cache-Control": "private, no-store"}
MARK_ACTIONS = {
    "record": "marks.record", "record_all": RECORD_ALL_MARKS, "flag": "marks.flag",
    "correct": "marks.correct", "annul": "marks.correct", "annul_all": "marks.correct",
}
BATCH_MARKS = {"record_all", "annul_all"}
RECORD_MARKS = {"record", "record_all"}
PREPARATION_STATES = {"", "Orçamento", "Em preparação"}


class MarkEvent(Base):
    __tablename__ = "pilot_mark_event"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    mark_id: Mapped[str] = mapped_column(String(500), index=True)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    action: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str] = mapped_column(String(500))
    previous: Mapped[dict] = mapped_column(JSONB)
    result: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class MarkCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["record", "record_all", "flag", "correct", "annul", "annul_all"]
    components: list[str] = Field(default_factory=list, max_length=1000)
    reason: str = Field(default="", max_length=500)
    version: str = Field(default="", max_length=80)


class HistoricalArticle(ArticleRead):
    workspace: dict
    revision_id: UUID | None


def components(article: HistoricalArticle) -> list[dict]:
    legacy_rows = article.workspace.get("codigos", [])
    values = [
        {"id": (legacy_rows[index].get("uid") or f"r{index}") if index < len(legacy_rows) else str(row.id),
         "name": row.code or f"Linha {index + 1}", "sectors": row.steps, "row": row}
        for index, row in enumerate(article.components)
    ]
    if article.assembly_steps:
        values.append({"id": "__art", "name": "Artigo completo (conjunto)", "sectors": article.assembly_steps, "row": None})
    # An ambiguous component identifier cannot identify an operation safely.
    identifiers = Counter(row["id"] for row in values)
    return [row for row in values if identifiers[row["id"]] == 1]


def mark_key(project: str, item: str, sector: str) -> str:
    return check_id("~".join((project, item, sector)))


def saved_mark(db: Session, shop: OperationalRecord, item: dict, sector: str) -> dict:
    key = mark_key(shop.id, item["uid"], sector)
    record = db.get(OperationalRecord, ("picagens", key))
    if record is None:
        return {}
    data = record.data
    if (data.get("lojaId"), data.get("itemUid"), data.get("artigoId"), data.get("setor")) != (
        shop.id, item["uid"], item["artigoId"], sector,
    ):
        raise AppError(status_code=409, code="mark_conflict", message="A picagem tem uma associação histórica incompatível.")
    return data


def may_mark(access: Access, action: str, shop: OperationalRecord, item: str, sector: str) -> bool:
    return (
        shop.data.get("estado") == "Em produção" and bool(access.routing.pole_for(shop.id, item, sector))
        and access.available("work.read", shop, sector, item) and access.available(action, shop, sector, item)
    )


def may_change_mark(access: Access, command: str, shop: OperationalRecord, item: str, sector: str) -> bool:
    action = MARK_ACTIONS[command]
    pole = access.routing.pole_for(shop.id, item, sector)
    if not pole:
        return False
    # Keep the original preparation workflow for unmapped projects with global access.
    if shop.id not in access.poles and (shop.data.get("estado") or "") in PREPARATION_STATES:
        return access.global_action(action)
    if not may_mark(access, action, shop, item, sector):
        return False
    return True


def may_view_operation(access: Access, shop: OperationalRecord, item: str, sector: str) -> bool:
    if access.global_action("work.read"):
        return True
    if shop.data.get("estado") != "Em produção":
        return False
    assigned = access.routing.pole_for(shop.id, item, sector)
    poles = [assigned] if assigned else access.routing.eligible(sector)
    return any(access.scoped("work.read", shop.id, sector, pole=pole) for pole in poles)


def article_for(db: Session, item: dict) -> HistoricalArticle | None:
    saved = historical_article(db, item)
    if saved is None:
        return None
    return HistoricalArticle.model_validate({
        **saved["article"], "workspace": saved["workspace"], "revision_id": item.get("revisionId"),
    })


def owns_mark(access: Access, saved: dict) -> bool:
    return any(isinstance(value, dict) and value.get("por") == str(access.user.id) for value in saved.values())


def describe_operations(db: Session, access: Access, shop: OperationalRecord, item: dict,
                        article: HistoricalArticle) -> list[dict]:
    rows = components(article)
    operations = []
    for sector, definition in access.routing.operations.items():
        if not may_view_operation(access, shop, item["uid"], sector):
            continue
        eligible = [row for row in rows if sector in row["sectors"]]
        if not eligible:
            continue
        try:
            data = saved_mark(db, shop, item, sector)
        except AppError:
            # Keep other operations available when a legacy key is ambiguous.
            continue
        saved = data.get("comps", {})
        can_flag = bool(saved) and (access.global_action("marks.flag") or owns_mark(access, saved))
        operations.append({
            "sector": sector, "sector_label": definition["name"],
            "pole": (pole := access.routing.pole_for(shop.id, item["uid"], sector)),
            "pole_label": access.routing.poles.get(pole, {}).get("name", pole),
            "eligible_poles": [{"id": key, "name": access.routing.poles[key]["name"]}
                               for key in access.routing.eligible(sector)],
            "components": [{k: row[k] for k in ("id", "name")} for row in eligible],
            "completed": [row["id"] for row in eligible if row["id"] in saved],
            "version": data.get("atualizadoEm") or "",
            "can_export": sector == "corte" and may_mark(access, "cut.export", shop, item["uid"], sector),
            "can_record": may_change_mark(access, "record", shop, item["uid"], sector),
            "can_record_all": may_change_mark(access, "record_all", shop, item["uid"], sector),
            "can_correct": may_change_mark(access, "correct", shop, item["uid"], sector),
            "can_annul_all": may_change_mark(access, "annul_all", shop, item["uid"], sector),
            "can_flag": can_flag and may_change_mark(access, "flag", shop, item["uid"], sector),
            "flagged": bool(data.get("erroSinalizado")),
            "flag_reason": data.get("erroSinalizado", {}).get("motivo"),
        })
    return operations


@router.get("/projects/{project}/items/{item_id}/marks")
def read_marks(project: str, item_id: str, response: Response, db: Session = Depends(get_db_session),
               access: Access = Depends(get_access)) -> list[dict]:
    response.headers.update(PRIVATE)
    shop = db.get(OperationalRecord, ("lojas", check_id(project)))
    if shop is None:
        raise forbidden()
    item = next((row for row in shop_items(shop) if row["uid"] == item_id), None)
    article = article_for(db, item) if item else None
    if not article:
        raise forbidden()
    operations = describe_operations(db, access, shop, item, article)
    if not operations and not access.global_action("work.read"):
        raise forbidden()
    return operations


@router.get("/work")
def work(response: Response, db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> dict:
    response.headers.update(PRIVATE)
    projects = []
    articles: dict[tuple[UUID, str | None], HistoricalArticle | None] = {}
    if access.awaiting_scope():
        return {"projects": [], "awaiting_scope": True}
    project_types = {row["id"]: row for row in type_snapshot(db)["types"]}
    customers = {row["id"]: row for row in customer_snapshot(db)["customers"]}
    for shop in access.shops:
        technical = access.global_action("work.read") or access.technical_action("work.read", shop.id)
        project_items = []
        for item in shop_items(shop):
            article_id = internal_id("article", item["artigoId"])
            key = (article_id, item.get("revisionId") or item.get("legacySnapshotId"))
            if key not in articles:
                articles[key] = article_for(db, item)
            article = articles[key]
            if article is None:
                continue
            operations = describe_operations(db, access, shop, item, article)
            if not (technical or operations):
                continue

            project_items.append({
                "id": item["uid"], "article_id": str(article.id), "reference": article.reference, "name": article.name,
                "description": article.description if technical else "", "category": article.category if technical else "",
                "dimensions": article.dimensions if technical else "", "editable": False, "operations": operations,
                "revision_id": str(article.revision_id) if article.revision_id else None,
                "drawings": [{"id": str(doc.id), "name": doc.name} for doc in article.documents
                             if access.global_action("drawings.read")],
            })
        if project_items or technical:
            projects.append({
                "id": shop.id, "name": shop.data.get("nome") or shop.id, "pole": access.poles.get(shop.id),
                "items": project_items, "project_type": project_types.get(shop.data.get("projectTypeId")),
                "customer": customers.get(shop.data.get("customerId")),
                "can_export": any(op["can_export"] for item in project_items for op in item["operations"]),
            })
    return {"projects": projects, "awaiting_scope": access.awaiting_scope()}


class PoleAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pole: str = Field(max_length=64)


@router.put("/projects/{project}/items/{item_id}/operations/{sector}/pole", dependencies=[Depends(require_csrf)])
def assign_pole(project: str, item_id: str, sector: str, payload: PoleAssignment,
                db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> Response:
    if not (access.global_action(ASSIGN_OPERATION_POLE) or access.scoped(ASSIGN_OPERATION_POLE, project, sector, pole=payload.pole)):
        raise forbidden()
    lock_workspace(db)
    shop = db.get(OperationalRecord, ("lojas", check_id(project)))
    item = next((row for row in shop_items(shop) if row["uid"] == item_id), None) if shop else None
    article = article_for(db, item) if item else None
    if article is None or not any(sector in row["sectors"] for row in components(article)):
        raise AppError(status_code=404, code="operation_not_found", message="Operação não encontrada.")
    if payload.pole not in access.routing.eligible(sector):
        raise AppError(status_code=422, code="pole_not_eligible", message="O polo não é elegível para esta operação.")
    assigned = db.get(OperationPole, (project, item_id, sector))
    previous = saved_mark(db, shop, item, sector)
    if assigned and assigned.pole != payload.pole and (previous.get("comps") or previous.get("polo")):
        raise AppError(status_code=409, code="operation_marked", message="A operação já tem picagens no polo atribuído.")
    if not assigned or assigned.pole != payload.pole:
        db.merge(OperationPole(project=project, item=item_id, sector=sector, pole=payload.pole,
                               assigned_by=access.user.id, assigned_at=datetime.now(UTC)))
        db.commit()
    return Response(status_code=204, headers=PRIVATE)


def write_mark_event(db: Session, actor_id: UUID, key: str, action: str, reason: str,
                     previous: dict, result: dict) -> None:
    db.merge(OperationalRecord(collection="picagens", id=key, data=result))
    db.add(MarkEvent(mark_id=key, actor_id=actor_id, action=action, reason=reason,
                     previous=previous, result=result))


@router.post("/projects/{project}/items/{item_id}/marks/{sector}", dependencies=[Depends(require_csrf)])
def save_mark(project: str, item_id: str, sector: str, payload: MarkCommand,
              db: Session = Depends(get_db_session), access: Access = Depends(get_access)) -> Response:
    lock_workspace(db)
    shop = db.get(OperationalRecord, ("lojas", check_id(project)))
    command = payload.action
    if shop is None or not may_change_mark(access, command, shop, item_id, sector):
        raise forbidden()
    item = next((row for row in shop_items(shop) if row["uid"] == item_id), None)
    article = article_for(db, item) if item else None
    eligible = {row["id"] for row in components(article) if sector in row["sectors"]} if article else set()
    if not eligible:
        raise forbidden()
    key = mark_key(project, item_id, sector)
    previous = saved_mark(db, shop, item, sector)
    saved = previous.get("comps", {})
    reason = payload.reason.strip()
    selected = set(payload.components)
    if selected - eligible or len(selected) != len(payload.components) or (command in BATCH_MARKS and selected):
        raise AppError(status_code=422, code="invalid_components", message="Seleção de componentes inválida para o setor.")
    if command not in RECORD_MARKS and not reason:
        raise AppError(status_code=422, code="reason_required", message="Indique o motivo.")
    if payload.version != (previous.get("atualizadoEm") or ""):
        raise AppError(status_code=409, code="mark_changed", message="A picagem mudou. Atualize e tente novamente.")
    now = datetime.now(UTC).isoformat()
    actor = str(access.user.id)
    data = {**previous, "lojaId": project, "itemUid": item_id, "artigoId": item["artigoId"], "setor": sector,
            "atualizadoEm": now}
    if command == "flag":
        if selected or not saved or not (access.global_action("marks.flag") or owns_mark(access, saved)):
            raise forbidden()
        data["erroSinalizado"] = {"por": actor, "em": now, "motivo": reason}
    else:
        if command in RECORD_MARKS:
            if command == "record_all":
                selected = eligible - saved.keys()
                if not selected and not reason:
                    return Response(status_code=204, headers=PRIVATE)
            if reason or not selected:
                raise AppError(status_code=422, code="empty_mark", message="Escolha componentes por picar.")
            if selected & saved.keys():
                raise AppError(status_code=409, code="already_marked", message="Uma picagem gravada só pode ser sinalizada.")
            selected |= saved.keys()
        elif not saved:
            raise AppError(status_code=409, code="no_saved_mark", message="Ainda não existe uma picagem para corrigir.")
        else:
            if command == "annul" and selected:
                raise AppError(status_code=422, code="invalid_components", message="A anulação remove toda a picagem.")
            data.pop("erroSinalizado", None)
        data["comps"] = {component: saved.get(component, {"em": now, "por": actor}) for component in sorted(selected)}
    data["polo"] = access.routing.pin_pole(project, item_id, sector, access.user.id)
    if command in RECORD_MARKS and sector == "corte" and (shop.data.get("estado") or "") in PREPARATION_STATES:
        shop.data = {**shop.data, "estado": "Em produção"}
    action = "annul" if command == "correct" and not selected else command
    write_mark_event(db, access.user.id, key, action, reason, previous, data)
    db.commit()
    return Response(status_code=204, headers=PRIVATE)


def csv_cell(value: str) -> str:
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")) else value


@router.get("/projects/{project}/cut-list")
def export_cut_list(project: str, pole: str | None = None, db: Session = Depends(get_db_session),
                    access: Access = Depends(get_access)) -> Response:
    shop = db.get(OperationalRecord, ("lojas", check_id(project)))
    if shop is None:
        raise forbidden()
    allowed_items = [item for item in shop_items(shop) if may_mark(access, "cut.export", shop, item["uid"], "corte")
                     and (pole is None or pole == access.routing.pole_for(project, item["uid"], "corte"))]
    if not allowed_items:
        raise forbidden()
    output = StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(("Artigo", "Peça", "Material", "Comprimento de corte", "Largura de corte", "Espessura de corte",
                     "Quantidade por artigo", "Quantidade de artigos", "Quantidade de peças"))
    for item in allowed_items:
        article = article_for(db, item)
        try:
            quantity = Decimal(str(item.get("qtd") or "0").replace(",", "."))
        except InvalidOperation:
            continue
        if not quantity.is_finite() or quantity <= 0 or quantity > 2_147_483_647:
            continue
        for part in components(article) if article else []:
            row = part["row"]
            if row is not None and "corte" in part["sectors"]:
                per_article = Decimal(row.quantity) / (article.furniture_quantity or 1)
                writer.writerow((csv_cell(article.reference), csv_cell(row.code), csv_cell(row.material.name),
                                 row.cut_length, row.cut_width, row.cut_thickness,
                                 f"{per_article:.3f}".replace(".", ","), f"{quantity:f}".replace(".", ","),
                                 f"{per_article * quantity:.3f}".replace(".", ",")))
    return Response("\ufeff" + output.getvalue(), media_type="text/csv", headers={
        **PRIVATE, "Content-Disposition": 'attachment; filename="lista-de-corte.csv"',
    })
