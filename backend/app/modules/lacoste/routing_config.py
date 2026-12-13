"""Persist configuration and resolve each operation's actual work location."""

from datetime import datetime
from functools import cached_property
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import DateTime, ForeignKey, String, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.errors import AppError
from app.db.base import Base
from app.modules.catalog.models import Article


class RoutingSettings(Base):
    __tablename__ = "operation_routing"
    id: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[int]
    data: Mapped[dict] = mapped_column(JSONB)


class OperationPole(Base):
    __tablename__ = "operation_pole"
    project: Mapped[str] = mapped_column(String(500), primary_key=True)
    item: Mapped[str] = mapped_column(String(500), primary_key=True)
    sector: Mapped[str] = mapped_column(String(32), primary_key=True)
    pole: Mapped[str] = mapped_column(String(64))
    assigned_by: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Pole(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    name: str = Field(min_length=1, max_length=80)
    active: bool = True


class Operation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")
    name: str = Field(min_length=1, max_length=80)
    short: str = Field(min_length=1, max_length=8)
    active: bool = True
    poles: list[str] = Field(min_length=1, max_length=50)


class Template(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    name: str = Field(min_length=1, max_length=80)
    active: bool = True
    steps: list[str] = Field(min_length=1, max_length=100)


class PieceRules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    melamina: list[str] = Field(max_length=100)
    folha: list[str] = Field(max_length=100)
    mdf: list[str] = Field(max_length=100)
    ferragem: list[str] = Field(max_length=100)


class Rules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    piece: PieceRules
    edges: list[str] = Field(max_length=100)
    cnc: list[str] = Field(max_length=100)
    assembly_single: list[str] = Field(max_length=100)
    assembly_multiple: list[str] = Field(max_length=100)


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    poles: list[Pole] = Field(min_length=1, max_length=50)
    operations: list[Operation] = Field(min_length=1, max_length=100)
    templates: list[Template] = Field(max_length=200)
    rules: Rules

    @model_validator(mode="after")
    def check_references(self):
        for entries in (self.poles, self.operations, self.templates):
            if len({entry.id for entry in entries}) != len(entries):
                raise ValueError("Identificadores repetidos.")
        pole_ids = {pole.id for pole in self.poles}
        active_poles = {pole.id for pole in self.poles if pole.active}
        operation_ids = {step.id for step in self.operations}
        for operation in self.operations:
            if len(set(operation.poles)) != len(operation.poles) or not set(operation.poles) <= pole_ids:
                raise ValueError("Polos inválidos para a operação.")
            if operation.active and not set(operation.poles) & active_poles:
                raise ValueError("Uma operação ativa precisa de um polo elegível ativo.")
        rule_lists = [*self.rules.piece.model_dump().values(), self.rules.edges, self.rules.cnc,
                      self.rules.assembly_single, self.rules.assembly_multiple]
        for steps in [*rule_lists, *(template.steps for template in self.templates)]:
            if not set(steps) <= operation_ids or len(set(steps)) != len(steps):
                raise ValueError("A configuração tem operações desconhecidas ou repetidas.")
        return self


def template_uses(data: dict) -> set[str]:
    rows = data.get("codigos")
    return {entry["gamaId"] for entry in [data, *(rows if isinstance(rows, list) else [])]
            if isinstance(entry, dict) and isinstance(entry.get("gamaId"), str)}


def read_settings(db: Session) -> dict:
    row = db.get(RoutingSettings, 1)
    return {"revision": row.revision, **row.data}


def save_settings(db: Session, update: SettingsUpdate) -> dict:
    row = db.get(RoutingSettings, 1, with_for_update=True)
    if row.revision != update.revision:
        raise AppError(status_code=409, code="routing_changed", message="As definições mudaram. Volte a carregá-las.")
    current = row.data
    for area in ("poles", "operations"):
        new = {entry.id for entry in getattr(update, area)}
        if not {entry["id"] for entry in current[area]} <= new:
            raise AppError(status_code=422, code="routing_remove", message="Arquive os polos e operações que deixou de usar.")
    deleted = {entry["id"] for entry in current["templates"]} - {entry.id for entry in update.templates}
    if deleted and any(deleted & template_uses(data) for data in db.scalars(
        select(Article.lacoste_data).where(Article.lacoste_data.is_not(None)),
    )):
        raise AppError(status_code=409, code="template_in_use", message="Esta gama está em uso. Arquive-a para manter as atribuições.")
    row.data = update.model_dump(exclude={"revision"})
    row.revision += 1
    db.commit()
    return {"revision": row.revision, **row.data}


def validate_templates(db: Session, data: dict, previous: dict) -> None:
    usage = template_uses(data)
    if not usage:
        return
    row = db.get(RoutingSettings, 1, with_for_update={"read": True})
    templates = {entry["id"]: entry["active"] for entry in row.data["templates"]}
    if any(key not in templates or (not templates[key] and key not in template_uses(previous)) for key in usage):
        raise AppError(status_code=422, code="template_unavailable", message="A gama escolhida foi arquivada ou eliminada.")


class Routing:
    def __init__(self, db: Session):
        self.db = db

    @cached_property
    def settings(self) -> dict:
        return read_settings(self.db)

    @cached_property
    def poles(self) -> dict[str, dict]:
        return {pole["id"]: pole for pole in self.settings["poles"]}

    @cached_property
    def operations(self) -> dict[str, dict]:
        return {entry["id"]: entry for entry in self.settings["operations"]}

    @cached_property
    def assignments(self) -> dict[str, dict[str, dict[str, str]]]:
        result: dict[str, dict[str, dict[str, str]]] = {}
        for row in self.db.scalars(select(OperationPole)):
            result.setdefault(row.project, {}).setdefault(row.item, {})[row.sector] = row.pole
        return result

    def eligible(self, sector: str) -> list[str]:
        step = self.operations.get(sector)
        return [pole for pole in step["poles"] if self.poles[pole]["active"]] if step and step["active"] else []

    def pole_for(self, project: str, item: str, sector: str) -> str | None:
        explicit = self.assignments.get(project, {}).get(item, {}).get(sector)
        eligible = self.eligible(sector)
        # Explicit historical allocations remain valid when eligibility is edited.
        implicit = eligible[0] if sector not in {"montagem", "embalagem"} and len(eligible) == 1 else None
        return explicit or implicit

    def pin_pole(self, project: str, item: str, sector: str, actor: UUID) -> str | None:
        """Freeze an implicitly resolved site when creating the first operational record."""
        pole = self.pole_for(project, item, sector)
        if pole and sector not in self.assignments.get(project, {}).get(item, {}):
            self.db.add(OperationPole(project=project, item=item, sector=sector, pole=pole, assigned_by=actor))
            self.assignments.setdefault(project, {}).setdefault(item, {})[sector] = pole
        return pole
