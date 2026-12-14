"""Pilot roles and live per-request authorization."""

from collections import defaultdict
from datetime import datetime
from functools import cached_property
import re
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import CheckConstraint, ForeignKey, String, func, select, text
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.errors import AppError
from app.db.base import Base
from app.modules.catalog.models import Article, Document
from app.modules.identity.models import UserAccount
from app.modules.lacoste.contract import internal_id
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.routing_config import Routing

Role = Literal["superadmin", "admin", "technical", "production", "operator"]
ROLES: dict[Role, str] = {
    "superadmin": "Superadmin",
    "admin": "Admin",
    "technical": "Gabinete Técnico",
    "production": "Responsável de Produção",
    "operator": "Operador",
}
RECORD_ALL_MARKS = "marks.record_all"
MANAGE_ROUTING = "routing.manage"
ASSIGN_OPERATION_POLE = "operation_pole.assign"
GLOBAL_ROLES = {"superadmin", "admin"}
# action, area, label, initial role grants, availability
ACTIONS = (
    ("access.manage", "Administração", "Gerir acessos e convites", ("superadmin",), "fixed"),
    ("data.backup", "Administração", "Importar e exportar a cópia completa", ("superadmin",), "fixed"),
    (MANAGE_ROUTING, "Definições", "Gerir gamas operatórias e tipos de projeto", ("superadmin", "admin"), "fixed"),
    ("work.read", "Projetos e desenhos", "Consultar trabalho no âmbito atribuído", tuple(ROLES), "available"),
    ("drawings.read", "Projetos e desenhos", "Consultar desenhos e anexos", tuple(ROLES), "available"),
    ("technical.edit", "Gabinete Técnico", "Editar dados técnicos", ("superadmin", "technical"), "available"),
    ("revision.validate", "Gabinete Técnico", "Validar revisões", ("technical",), "pending"),
    ("work.release", "Gabinete Técnico", "Libertar trabalho para fabrico", ("technical",), "pending"),
    ("work.organize", "Produção", "Organizar prioridades do trabalho libertado", ("production",), "pending"),
    ("cut.export", "Produção", "Exportar listas de corte", ("superadmin", "production"), "available"),
    (ASSIGN_OPERATION_POLE, "Produção", "Atribuir o polo de uma operação", ("superadmin", "admin"), "fixed"),
    ("marks.record", "Picagens", "Registar picagens", ("superadmin", "operator"), "available"),
    (RECORD_ALL_MARKS, "Picagens", "Concluir uma operação em lote", ("superadmin", "production"), "available"),
    ("marks.flag", "Picagens", "Sinalizar um erro numa picagem gravada", ("operator",), "available"),
    ("marks.correct", "Picagens", "Corrigir ou anular picagens com motivo", ("production",), "available"),
    ("block.report", "Bloqueios", "Registar uma ocorrência ou bloqueio", ("operator",), "pending"),
    ("block.validate", "Bloqueios", "Validar a correção técnica", ("technical",), "pending"),
    ("block.resume", "Bloqueios", "Confirmar a retoma da operação", ("production",), "pending"),
)
LOCKED = {key for key, _, _, _, state in ACTIONS if state == "fixed"}
ACTIVE = {key for key, _, _, _, state in ACTIONS if state != "pending"}
ADMIN_ACTIONS = {
    "work.read", "drawings.read", "technical.edit", MANAGE_ROUTING, ASSIGN_OPERATION_POLE, "cut.export",
    "marks.record", RECORD_ALL_MARKS, "marks.flag", "marks.correct",
}


def editable_permission(action: str, role: Role) -> bool:
    return role not in GLOBAL_ROLES and action not in LOCKED and (
        action != RECORD_ALL_MARKS or role == "production"
    )


class RoleAssignment(Base):
    __tablename__ = "pilot_role_assignment"
    __table_args__ = (
        CheckConstraint(
            "(role = 'technical' AND project <> '' AND pole = '' AND sector = '') OR "
            "(role = 'production' AND project = '' AND pole <> '') OR "
            "(role = 'operator' AND project = '' AND ("
            "(pole = '' AND sector = '') OR (pole <> '' AND sector <> '')))",
            name="valid_scope",
        ),
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(16), primary_key=True)
    project: Mapped[str] = mapped_column(String(500), primary_key=True, default="")
    pole: Mapped[str] = mapped_column(String(64), primary_key=True, default="")
    sector: Mapped[str] = mapped_column(String(32), primary_key=True, default="")


class OperationalAdmin(Base):
    __tablename__ = "pilot_operational_admin"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="CASCADE"), primary_key=True)


class ProjectPole(Base):
    __tablename__ = "pilot_project_pole"
    project: Mapped[str] = mapped_column(String(500), primary_key=True)
    pole: Mapped[str] = mapped_column(String(64))


class RolePermission(Base):
    __tablename__ = "pilot_role_permission"
    role: Mapped[str] = mapped_column(String(16), primary_key=True)
    action: Mapped[str] = mapped_column(String(40), primary_key=True)
    allowed: Mapped[bool]


class PermissionChange(Base):
    __tablename__ = "pilot_permission_change"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    role: Mapped[str] = mapped_column(String(16))
    action: Mapped[str] = mapped_column(String(40))
    allowed: Mapped[bool]
    changed_by: Mapped[UUID] = mapped_column(ForeignKey("user_account.id", ondelete="RESTRICT"))
    changed_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Assignment(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")
    role: Role
    project: str = Field(default="", max_length=500)
    pole: str = Field(default="", max_length=64)
    sector: str = Field(default="", max_length=32)


def forbidden() -> AppError:
    return AppError(status_code=403, code="forbidden", message="Esta ação não está autorizada no âmbito atribuído.")


def lock_access_changes(db: Session) -> None:
    db.execute(text("SELECT pg_advisory_xact_lock(16001206)"))


def assignment_list(db: Session, user: UserAccount) -> list[Assignment]:
    scopes = [Assignment.model_validate(row) for row in db.scalars(
        select(RoleAssignment).where(RoleAssignment.user_id == user.id).order_by(
            RoleAssignment.role, RoleAssignment.project, RoleAssignment.pole, RoleAssignment.sector,
        )
    )]
    global_scopes = []
    if user.is_superadmin:
        global_scopes.append(Assignment(role="superadmin"))
    if db.get(OperationalAdmin, user.id) is not None:
        global_scopes.append(Assignment(role="admin"))
    return [*global_scopes, *scopes]


def valid_pole(pole: str) -> bool:
    return re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", pole) is not None


def shop_items(shop: OperationalRecord) -> list[dict]:
    return shop.data.get("itens", [])



class Access:
    def __init__(self, db: Session, user: UserAccount):
        self.db = db
        self.user = user
        self.scopes = assignment_list(db, user)
        self.grants: dict[str, set[str]] = defaultdict(set)
        for permission in db.scalars(select(RolePermission).where(
            RolePermission.role.in_({scope.role for scope in self.scopes if scope.role not in GLOBAL_ROLES}),
            RolePermission.allowed.is_(True),
        )):
            if permission.action in ACTIVE and editable_permission(permission.action, permission.role):
                self.grants[permission.role].add(permission.action)
        if user.is_superadmin:
            self.grants["superadmin"].update(ACTIVE)
        if any(scope.role == "admin" for scope in self.scopes):
            self.grants["admin"].update(ADMIN_ACTIONS)
        self.global_actions = self.grants["superadmin"] | self.grants["admin"]
        self.routing = Routing(db)
        self.poles = {row.project: row.pole for row in db.scalars(select(ProjectPole))}

    @cached_property
    def shops(self) -> list[OperationalRecord]:
        return list(self.db.scalars(select(OperationalRecord).where(
            OperationalRecord.collection == "lojas",
        ).order_by(OperationalRecord.id)))

    def technical_action(self, action: str, project: str) -> bool:
        return action in self.grants["technical"] and any(
            scope.role == "technical" and scope.project == project for scope in self.scopes
        )

    def global_action(self, action: str) -> bool:
        return action in self.global_actions

    def scoped(self, action: str, project: str, sector: str = "", *, pole: str | None = None,
               role: Role | None = None) -> bool:
        if self.global_action(action):
            return True
        return any(
            (role is None or scope.role == role) and action in self.grants[scope.role] and (
                (scope.role == "technical" and scope.project == project) or
                (pole and scope.pole == pole and (
                    (scope.role == "production" and not scope.sector) or (sector and scope.sector == sector)
                ))
            ) for scope in self.scopes
        )

    def available(self, action: str, shop: OperationalRecord, sector: str = "", item: str = "") -> bool:
        pole = self.routing.pole_for(shop.id, item, sector) if item else None
        return self.scoped(action, shop.id, sector, pole=pole)

    def catalogue_ids(self, action: str) -> set[UUID] | None:
        if self.global_action(action):
            return None
        # The global catalogue exposes full technical lists. Production roles use the scoped
        # work endpoint instead, where components are filtered before serialization.
        projects = {scope.project for scope in self.scopes if scope.role == "technical"
                    and action in self.grants[scope.role]}
        if not projects:
            return set()
        return {internal_id("article", item["artigoId"]) for shop in self.db.scalars(
            select(OperationalRecord).where(OperationalRecord.collection == "lojas", OperationalRecord.id.in_(projects))
        ) for item in shop_items(shop)}

    def require_article_edit(self, article_id: UUID) -> None:
        if self.global_action("technical.edit") and self.global_action("work.read"):
            return
        linked = [shop for shop in self.shops if any(
            internal_id("article", item["artigoId"]) == article_id for item in shop_items(shop)
        )]
        if not linked or not all(shop.data.get("estado") in {"", None, "Orçamento", "Em preparação"}
                                 and self.available("work.read", shop) and self.available("technical.edit", shop)
                                 for shop in linked):
            raise forbidden()

    def drawing_allowed(self, document: Document) -> bool:
        if self.global_action("drawings.read"):
            return True
        article = self.db.get(Article, document.article_id)
        if article is None:
            return False
        component = next((row for row in article.components if row.id == document.component_id), None)
        sectors = set(component.steps) if component else set(article.assembly_steps).union(
            *(row.steps for row in article.components)
        )
        if document.kind == "component" and component is None:
            sectors = set()
        for shop in self.shops:
            items = [item["uid"] for item in shop_items(shop) if internal_id("article", item["artigoId"]) == article.id]
            if not items:
                continue
            if self.technical_action("work.read", shop.id) and self.technical_action("drawings.read", shop.id):
                return True
            if shop.data.get("estado") == "Em produção" and any(
                self.routing.pole_for(shop.id, item, sector)
                and self.available("work.read", shop, sector, item)
                and self.available("drawings.read", shop, sector, item)
                for sector in sectors for item in items
            ):
                return True
        return False

    def awaiting_scope(self) -> bool:
        return not any(scope.role in GLOBAL_ROLES or scope.project or scope.pole for scope in self.scopes)
