"""Preserve shipment effects on scoped marks in the same transaction."""

from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.identity.permissions import Access, forbidden, shop_items
from app.modules.lacoste.contract import RecordInput
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.pilot import PREPARATION_STATES, article_for, components, mark_key, saved_mark, write_mark_event


def number(value: object) -> Decimal:
    try:
        count = Decimal(str(value).replace(",", "."))
    except InvalidOperation:
        return Decimal(0)
    return count if count.is_finite() else Decimal(0)


def invalid_shipment() -> AppError:
    return AppError(status_code=422, code="invalid_shipment", message="O envio tem artigos ou quantidades inválidas.")


def register_mapped_shipment(db: Session, access: Access, record: RecordInput) -> None:
    """The caller holds the workspace lock before checking inventory and writing history."""
    data = record.data
    project, item_id = data.get("lojaId"), data.get("itemUid")
    if not isinstance(project, str):
        raise invalid_shipment()
    shop = db.get(OperationalRecord, ("lojas", project))
    shipment_action = "shipments.annul" if data.get("tipo") == "anulacao" else "shipments.record"
    allowed_shipment = access.global_action(shipment_action) or (
        shop is not None and (
            access.scoped(shipment_action, project, pole=access.poles.get(project))
            or (isinstance(item_id, str) and any(
                access.available(shipment_action, shop, sector, item_id) for sector in access.routing.operations
            ))
        )
    )
    if not allowed_shipment or shop is None:
        raise forbidden()
    state = shop.data.get("estado") or ""
    preparation = project not in access.poles and state in PREPARATION_STATES
    if state != "Em produção" and not preparation:
        raise forbidden()
    item = next((row for row in shop_items(shop) if row["uid"] == item_id), None)
    article = article_for(db, item) if item else None
    if article is None or item["artigoId"] != data.get("artigoId"):
        raise invalid_shipment()

    kind = data.get("tipo", "")
    quantity = data.get("qtd")
    source = data.get("anulaId")
    if type(quantity) is not int or kind not in ("", "componentes", "anulacao"):
        raise invalid_shipment()
    key = ("envios", record.id)
    previous = db.get(OperationalRecord, key)
    if previous:
        params = ("lojaId", "itemUid", "artigoId", "qtd", "tipo", "anulaId")
        if all(previous.data.get(name) == data.get(name) for name in params) and (
            kind != "componentes" or previous.data.get("comps") == data.get("comps")
        ):
            return
        raise AppError(status_code=409, code="shipment_exists", message="O identificador do envio já foi utilizado.")

    history = list(db.scalars(select(OperationalRecord).where(
        OperationalRecord.collection == "envios", OperationalRecord.data["lojaId"].astext == project,
        OperationalRecord.data["itemUid"].astext == item_id,
    )))
    wanted = number(item.get("qtd"))
    shipped = sum(number(row.data.get("qtd", 0)) for row in history)
    parts = {row["id"]: row for row in components(article) if row["row"] is not None}
    now, actor = datetime.now(UTC).isoformat(), str(access.user.id)
    new = {"lojaId": project, "itemUid": item_id, "artigoId": item["artigoId"], "ref": article.reference,
           "loja": shop.data.get("nome") or project, "qtd": quantity, "em": now, "por": actor, "destino": "Polo 1"}
    if kind:
        new["tipo"] = kind
    if source and kind == "anulacao" and quantity == 0:
        original = next((row for row in history if row.id == source and row.data.get("tipo") == "componentes"), None)
        if original is None:
            raise invalid_shipment()
        if any(row.data.get("anulaId") == source for row in history):
            raise AppError(status_code=409, code="shipment_reversed", message="O envio de componentes já foi anulado.")
        new.update(anulaId=source, comps=original.data["comps"])
    elif kind == "componentes" and quantity == 0 and not source:
        requested = data.get("comps")
        if not isinstance(requested, list) or not requested:
            raise invalid_shipment()
        counts: Counter = Counter()
        for row in history:
            for part in row.data.get("comps", []):
                counts[part["uid"]] += number(part["qtd"]) * (-1 if row.data.get("tipo") == "anulacao" else 1)
        selected = set()
        for part in requested:
            if not isinstance(part, dict) or not isinstance(part.get("uid"), str):
                raise invalid_shipment()
            uid, n = part["uid"], part.get("qtd")
            if uid not in parts or uid in selected or type(n) is not int or not 0 < n <= parts[uid]["row"].quantity * wanted - counts[uid]:
                raise invalid_shipment()
            selected.add(uid)
        new["comps"] = requested
    elif (source or data.get("comps") or kind == "componentes"
          or (kind == "anulacao" and not -shipped <= quantity < 0)
          or (not kind and not 0 < quantity <= wanted - shipped)):
        raise invalid_shipment()
    elif (shipped < wanted <= shipped + quantity) or (shipped >= wanted > shipped + quantity):
        finished = quantity > 0
        new["marcas"] = []
        all_parts = components(article)
        for sector in access.routing.operations:
            if not access.routing.pole_for(project, item_id, sector):
                continue
            eligible = {row["id"] for row in all_parts if sector in row["sectors"]}
            if not eligible:
                continue
            before = saved_mark(db, shop, item, sector)
            old_marks = before.get("comps", {})
            if finished:
                added = sorted(eligible - old_marks.keys())
                marks = {**old_marks, **{uid: {"por": actor, "em": now, "envio": True} for uid in added}}
                new["marcas"].extend(sector + "|" + uid for uid in added)
            else:
                marks = {uid: mark for uid, mark in old_marks.items() if not mark.get("envio")}
            if marks != old_marks:
                after = {**before, "lojaId": project, "itemUid": item_id, "artigoId": item["artigoId"],
                         "setor": sector, "atualizadoEm": now, "comps": marks,
                         "polo": access.routing.pin_pole(project, item_id, sector, access.user.id)}
                write_mark_event(db, access.user.id, mark_key(project, item_id, sector),
                                 "shipment" if finished else "shipment_undo", f"Envio para Polo 1 · {record.id}",
                                 before, after)
                if preparation and finished and sector == "corte":
                    shop.data = {**shop.data, "estado": "Em produção"}
    db.add(OperationalRecord(collection="envios", id=record.id, data=new))
    db.commit()
