"""Project types and validation of assignments in workspace records."""
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.errors import AppError
from app.db.base import Base
from app.modules.lacoste.models import OperationalRecord


class ProjectTypeSettings(Base):
    __tablename__ = "project_type_settings"
    id: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[int]
    types: Mapped[list[dict]] = mapped_column(JSONB)


class ProjectType(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    name: str = Field(min_length=1, max_length=80)
    active: bool = True


class ProjectTypes(BaseModel):
    model_config = ConfigDict(extra="forbid")
    types: list[ProjectType] = Field(max_length=200)

    @model_validator(mode="after")
    def unique_values(self):
        if len({item.id for item in self.types}) != len(self.types):
            raise ValueError("Identificadores de tipo repetidos.")
        if len({item.name.casefold() for item in self.types}) != len(self.types):
            raise ValueError("Nomes de tipo repetidos.")
        return self


class ProjectTypeUpdate(ProjectTypes):
    revision: int = Field(ge=1)


def type_snapshot(db: Session) -> dict:
    settings = db.get(ProjectTypeSettings, 1)
    return {"types": settings.types, "revision": settings.revision}


def save_types(db: Session, update: ProjectTypeUpdate) -> dict:
    settings = db.get(ProjectTypeSettings, 1)
    if update.revision != settings.revision:
        raise AppError(status_code=409, code="project_types_changed", message="As definições mudaram. Volte a abri-las.")
    removed = {row["id"] for row in settings.types} - {row.id for row in update.types}
    if removed and db.scalar(select(OperationalRecord.id).where(
        OperationalRecord.collection == "lojas", OperationalRecord.data["projectTypeId"].astext.in_(removed),
    ).limit(1)) is not None:
        raise AppError(status_code=409, code="project_type_in_use", message="Este tipo está em uso. Pode arquivá-lo.")
    settings.types = [row.model_dump() for row in update.types]
    settings.revision += 1
    db.commit()
    return type_snapshot(db)


def restore_types(db: Session, backup: ProjectTypes, replace: bool) -> None:
    settings = db.get(ProjectTypeSettings, 1)
    current = {row["id"]: row for row in settings.types}
    incoming = {row.id: row.model_dump() for row in backup.types}
    merged = ({**incoming, **{key: row for key, row in current.items() if key not in incoming}}
              if replace or settings.revision == 1 else {**current, **{key: row for key, row in incoming.items() if key not in current}})
    if len(merged) > 200 or len({row["name"].casefold() for row in merged.values()}) != len(merged):
        raise AppError(status_code=409, code="project_type_conflict", message="A cópia tem tipos incompatíveis com a configuração atual.")
    if list(merged.values()) != settings.types:
        settings.types = list(merged.values())
        settings.revision += 1


def validate_project_type(db: Session, data: dict, existing: OperationalRecord | None, *,
                          require_type: bool, restoring: bool) -> None:
    previous = existing.data.get("projectTypeId") if existing else None
    if "projectTypeId" not in data and previous:
        data["projectTypeId"] = previous
    selected = data.get("projectTypeId")
    if selected in (None, ""):
        if require_type and existing is None:
            raise AppError(status_code=422, code="project_type_required", message="Escolha o tipo do novo projeto.")
        return
    definition = next((row for row in db.get(ProjectTypeSettings, 1).types if row["id"] == selected), None)
    if not definition or (not definition["active"] and selected != previous and not restoring):
        raise AppError(status_code=422, code="project_type_unavailable", message="Escolha um tipo de projeto disponível.")
