"""Customer catalogue and project zone validation in workspace records."""
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.errors import AppError
from app.db.base import Base
from app.modules.catalog.models import Article
from app.modules.lacoste.models import OperationalRecord


class CustomerSettings(Base):
    __tablename__ = "customer_settings"
    id: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[int]
    customers: Mapped[list[dict]] = mapped_column(JSONB)


class Customer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    name: str = Field(min_length=1, max_length=80)
    active: bool = True


class Customers(BaseModel):
    model_config = ConfigDict(extra="forbid")
    customers: list[Customer] = Field(max_length=500)

    @model_validator(mode="after")
    def unique_values(self):
        if len({item.id for item in self.customers}) != len(self.customers):
            raise ValueError("Identificadores de cliente repetidos.")
        if len({item.name.casefold() for item in self.customers}) != len(self.customers):
            raise ValueError("Nomes de cliente repetidos.")
        return self


class CustomerUpdate(Customers):
    revision: int = Field(ge=1)


def customer_snapshot(db: Session) -> dict:
    settings = db.get(CustomerSettings, 1)
    return {"customers": settings.customers, "revision": settings.revision}


def save_customers(db: Session, update: CustomerUpdate) -> dict:
    settings = db.get(CustomerSettings, 1)
    if update.revision != settings.revision:
        raise AppError(status_code=409, code="customers_changed", message="As definições de clientes mudaram. Volte a abri-las.")
    removed = {row["id"] for row in settings.customers} - {row.id for row in update.customers}
    if removed:
        used_in_project = db.scalar(select(OperationalRecord.id).where(
            OperationalRecord.collection == "lojas",
            OperationalRecord.data["customerId"].astext.in_(removed),
        ).limit(1)) is not None
        used_in_article = db.scalar(select(Article.id).where(
            Article.lacoste_data["customerId"].astext.in_(removed),
        ).limit(1)) is not None
        if used_in_project or used_in_article:
            raise AppError(status_code=409, code="customer_in_use", message="Este cliente está em uso. Pode arquivá-lo.")
    settings.customers = [row.model_dump() for row in update.customers]
    settings.revision += 1
    db.commit()
    return customer_snapshot(db)


def restore_customers(db: Session, backup: Customers, replace: bool) -> None:
    settings = db.get(CustomerSettings, 1)
    current = {row["id"]: row for row in settings.customers}
    incoming = {row.id: row.model_dump() for row in backup.customers}
    merged = ({**incoming, **{key: row for key, row in current.items() if key not in incoming}}
              if replace or settings.revision == 1
              else {**current, **{key: row for key, row in incoming.items() if key not in current}})
    if len(merged) > 500 or len({row["name"].casefold() for row in merged.values()}) != len(merged):
        raise AppError(status_code=409, code="customer_conflict", message="A cópia tem clientes incompatíveis com a configuração atual.")
    if list(merged.values()) != settings.customers:
        settings.customers = list(merged.values())
        settings.revision += 1


def validate_customer(db: Session, data: dict, previous_id: str | None, *, restoring: bool) -> None:
    if "customerId" not in data and previous_id:
        data["customerId"] = previous_id
    selected = data.get("customerId")
    if selected in (None, ""):
        return
    if not isinstance(selected, str):
        raise AppError(status_code=422, code="customer_unavailable", message="Escolha um cliente disponível.")
    definition = next((row for row in db.get(CustomerSettings, 1).customers if row["id"] == selected), None)
    if not definition or (not definition["active"] and selected != previous_id and not restoring):
        raise AppError(status_code=422, code="customer_unavailable", message="Escolha um cliente disponível.")


def validate_project_zones(data: dict) -> None:
    zones_raw = data.get("zonas")
    if zones_raw is None:
        zones_raw = []
    if not isinstance(zones_raw, list) or len(zones_raw) > 200 or not all(isinstance(row, dict) for row in zones_raw):
        raise AppError(status_code=422, code="invalid_zones", message="Lista de zonas inválida.")
    parent_by_id: dict[str, str | None] = {}
    for row in zones_raw:
        zone_id = row.get("id")
        name = row.get("nome")
        parent_id = row.get("parentId")
        if not isinstance(zone_id, str) or not 1 <= len(zone_id) <= 64 or zone_id in parent_by_id:
            raise AppError(status_code=422, code="invalid_zones", message="Identificador de zona inválido ou repetido.")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
            raise AppError(status_code=422, code="invalid_zones", message="Indique o nome de cada zona (até 80 caracteres).")
        if parent_id not in (None, "") and not isinstance(parent_id, str):
            raise AppError(status_code=422, code="invalid_zones", message="Zona pai inválida.")
        parent_by_id[zone_id] = parent_id or None

    for zone_id, parent_id in parent_by_id.items():
        if parent_id is not None and parent_id not in parent_by_id:
            raise AppError(status_code=422, code="invalid_zones", message="A zona pai indicada não existe neste projeto.")
        seen = {zone_id}
        cursor = parent_id
        while cursor is not None:
            if cursor in seen:
                raise AppError(status_code=422, code="zone_cycle", message="As zonas não podem formar ciclos.")
            seen.add(cursor)
            cursor = parent_by_id[cursor]

    items = data.get("itens") or []
    for item in items:
        if not isinstance(item, dict):
            continue
        zone_id = item.get("zonaId")
        if zone_id in (None, ""):
            continue
        if not isinstance(zone_id, str) or zone_id not in parent_by_id:
            raise AppError(status_code=422, code="invalid_zone", message="A zona atribuída a um artigo não existe neste projeto.")
