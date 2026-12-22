"""Operational roles, permission matrix and live per-request authorization."""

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
from app.modules.catalog.models import Document
from app.modules.identity.models import UserAccount
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.routing_config import Routing

Role = Literal[
    "superadmin",
    "admin",
    "manager",
    "technical",
    "production",
    "operator",
    "logistics",
    "installation",
    "viewer",
]
ROLES: dict[Role, str] = {
    "superadmin": "Superadmin",
    "admin": "Admin",
    "manager": "Gestor de Projeto",
    "technical": "Gabinete Técnico",
    "production": "Resp. Produção",
    "operator": "Operador",
    "logistics": "Logística",
    "installation": "Instalação",
    "viewer": "Consulta",
}
RECORD_ALL_MARKS = "marks.record_all"
MANAGE_ROUTING = "routing.manage"
MANAGE_CUSTOMERS = "customers.manage"
MANAGE_PROJECT_TYPES = "project_types.manage"
ASSIGN_OPERATION_POLE = "operation_pole.assign"
GLOBAL_ROLES = {"superadmin", "admin"}
UNSCOPED_ROLES = {"manager", "technical", "installation", "viewer"}
POLE_SCOPED_ROLES = {"production", "logistics"}
READ_ACTIONS = {"work.read", "library.read", "fabrico.read", "production.read", "drawings.read"}

# (action, area, label, initial role grants, availability)
ACTIONS = (
    # A. Projetos e Zonas
    ("work.read", "Projetos e Zonas", "Ver lista e ficha de projetos", tuple(ROLES), "available"),
    ("projects.edit", "Projetos e Zonas", "Criar / editar / duplicar projeto", ("superadmin", "admin", "manager", "technical"), "available"),
    ("projects.delete", "Projetos e Zonas", "Apagar projeto", ("superadmin", "admin"), "available"),
    ("projects.state", "Projetos e Zonas", "Alterar estado do projeto", ("superadmin", "admin", "manager", "technical", "production"), "available"),
    ("projects.zones", "Projetos e Zonas", "Gerir zonas do projeto", ("superadmin", "admin", "manager", "technical"), "available"),
    ("projects.items", "Projetos e Zonas", "Adicionar / remover artigos, quantidades e zona no projeto", ("superadmin", "admin", "manager", "technical"), "available"),
    ("projects.close", "Projetos e Zonas", "Encerrar projeto", ("superadmin", "admin", "manager"), "pending"),
    # B. Biblioteca de artigos e Engenharia
    ("library.read", "Biblioteca de artigos e Engenharia", "Ver Biblioteca de artigos e fichas", tuple(ROLES), "available"),
    ("technical.edit", "Biblioteca de artigos e Engenharia", "Criar / editar / apagar artigos e atribuir cliente", ("superadmin", "admin", "technical"), "available"),
    ("library.import", "Biblioteca de artigos e Engenharia", "Importar pastas de referências / Excel", ("superadmin", "admin", "technical"), "available"),
    ("library.bom", "Biblioteca de artigos e Engenharia", "Editar lista de corte (BOM) e gama operatória do artigo", ("superadmin", "admin", "technical"), "available"),
    ("drawings.manage", "Biblioteca de artigos e Engenharia", "Carregar / apagar desenhos técnicos e PDFs", ("superadmin", "admin", "technical"), "available"),
    ("drawings.read", "Biblioteca de artigos e Engenharia", "Consultar / imprimir desenhos autorizados", tuple(ROLES), "available"),
    ("revision.validate", "Biblioteca de artigos e Engenharia", "Validar / aprovar revisão técnica", ("superadmin", "admin", "technical"), "available"),
    ("work.release", "Biblioteca de artigos e Engenharia", "Libertar revisão / projeto para fabrico", ("superadmin", "admin", "technical"), "pending"),
    # C. Produção e Corte
    ("production.read", "Produção e Corte", "Ver Lista de Produção e operações por polo", ("superadmin", "admin", "manager", "technical", "production", "logistics", "viewer"), "available"),
    ("cut.export", "Produção e Corte", "Exportar listas de corte (Excel / CSV / PDF)", ("superadmin", "admin", "technical", "production"), "available"),
    ("cnc.search", "Produção e Corte", "Pesquisar Centros de Máquina (CNC)", ("superadmin", "admin", "technical", "production"), "available"),
    (ASSIGN_OPERATION_POLE, "Produção e Corte", "Atribuir / alterar o polo de uma operação", ("superadmin", "admin", "production"), "available"),
    ("work.organize", "Produção e Corte", "Definir prioridades operacionais e lotes", ("superadmin", "admin", "manager", "production"), "pending"),
    # D. Fabrico, Picagens e Envios Polo 1
    ("fabrico.read", "Fabrico, Picagens e Envios Polo 1", "Ver painel de Fabrico (Por projeto / Por setor / Histórico)", ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "viewer"), "available"),
    ("marks.record", "Fabrico, Picagens e Envios Polo 1", "Picar operações componente a componente (1 toque)", ("superadmin", "admin", "production", "operator"), "available"),
    (RECORD_ALL_MARKS, "Fabrico, Picagens e Envios Polo 1", "Concluir operação toda em lote (2 toques)", ("superadmin", "admin", "production"), "available"),
    ("marks.flag", "Fabrico, Picagens e Envios Polo 1", "Sinalizar erro numa picagem gravada", ("superadmin", "admin", "production", "operator"), "available"),
    ("marks.correct", "Fabrico, Picagens e Envios Polo 1", "Corrigir ou anular picagens com motivo (3 toques)", ("superadmin", "admin", "production"), "available"),
    ("shipments.record", "Fabrico, Picagens e Envios Polo 1", "Registar envio para Polo 1 e imprimir etiquetas A5", ("superadmin", "admin", "production", "logistics"), "available"),
    ("shipments.annul", "Fabrico, Picagens e Envios Polo 1", "Anular envio para Polo 1", ("superadmin", "admin", "production", "logistics"), "available"),
    # E. Ocorrências, Tarefas e Retrabalho
    ("block.report", "Ocorrências, Tarefas e Retrabalho", "Registar ocorrência / bloquear componente", ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation"), "pending"),
    ("tasks.submit", "Ocorrências, Tarefas e Retrabalho", "Submeter tarefa para «A validar» (D06)", ("superadmin", "admin", "manager", "technical", "production", "operator", "logistics", "installation"), "pending"),
    ("block.validate", "Ocorrências, Tarefas e Retrabalho", "Validar / concluir ou devolver tarefa / correção técnica", ("superadmin", "admin", "manager", "technical", "production"), "pending"),
    ("block.resume", "Ocorrências, Tarefas e Retrabalho", "Confirmar retoma da operação / retrabalho", ("superadmin", "admin", "production"), "pending"),
    # F. Logística e Instalação
    ("logistics.manage", "Logística e Instalação", "Gerir transferências, receção, volumes e expedição", ("superadmin", "admin", "production", "logistics"), "pending"),
    ("installation.record", "Logística e Instalação", "Registar instalação em obra", ("superadmin", "admin", "installation"), "pending"),
    # G. Definições e Administração
    (MANAGE_CUSTOMERS, "Definições e Administração", "Gerir Clientes (Definições → Clientes)", ("superadmin", "admin", "manager"), "available"),
    (MANAGE_PROJECT_TYPES, "Definições e Administração", "Gerir Tipos de projeto (Definições → Tipos de projeto)", ("superadmin", "admin"), "available"),
    (MANAGE_ROUTING, "Definições e Administração", "Gerir Gamas operatórias e Tipos de placa (Definições)", ("superadmin", "admin", "technical"), "available"),
    ("access.manage", "Definições e Administração", "Gerir Utilizadores, Convites e Perfis (Administração)", ("superadmin",), "fixed"),
    ("permissions.manage", "Definições e Administração", "Editar Matriz de Permissões (Administração)", ("superadmin",), "fixed"),
    ("audit.read", "Definições e Administração", "Consultar registo de Auditoria (Administração)", ("superadmin", "admin"), "pending"),
    ("data.backup", "Definições e Administração", "Exportar / importar cópia completa (Dados)", ("superadmin",), "fixed"),
)
LOCKED = {key for key, _, _, _, state in ACTIONS if state == "fixed"}
ACTIVE = {key for key, _, _, _, state in ACTIONS if state != "pending"}
ADMIN_ACTIONS = {key for key, _, _, granted, state in ACTIONS if "admin" in granted and state != "pending"}
ADMIN_MATRIX_ACTIONS = {key for key, _, _, granted, _ in ACTIONS if "admin" in granted}


def editable_permission(action: str, role: Role) -> bool:
    return role not in GLOBAL_ROLES and action not in LOCKED


class RoleAssignment(Base):
    __tablename__ = "pilot_role_assignment"
    __table_args__ = (
        CheckConstraint(
            "(role IN ('manager', 'technical', 'installation', 'viewer') AND project = '' AND pole = '' AND sector = '') OR "
            "(role = 'production' AND project = '' AND (pole <> '' OR sector = '')) OR "
            "(role = 'logistics' AND project = '' AND sector = '') OR "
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


def _is_unscoped_assignment(scope: Assignment) -> bool:
    if scope.role in GLOBAL_ROLES or scope.role in UNSCOPED_ROLES:
        return True
    if scope.role in POLE_SCOPED_ROLES:
        return not scope.pole and not scope.sector
    return False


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

        self.global_actions: set[str] = set()
        self.scoped_actions: set[str] = set()
        for scope in self.scopes:
            if scope.role == "operator" and not scope.pole:
                continue
            role_actions = self.grants[scope.role]
            if _is_unscoped_assignment(scope):
                self.global_actions.update(role_actions)
            else:
                # Todos os utilizadores com âmbito ativo veem todos os projetos/módulos permitidos pela matriz;
                # as restrições de polo e setor aplicam-se às ações operacionais.
                self.global_actions.update(role_actions & READ_ACTIONS)
                self.scoped_actions.update(role_actions - READ_ACTIONS)
        self.scoped_actions -= self.global_actions
        self.routing = Routing(db)
        self.poles = {row.project: row.pole for row in db.scalars(select(ProjectPole))}

    @cached_property
    def shops(self) -> list[OperationalRecord]:
        return list(self.db.scalars(select(OperationalRecord).where(
            OperationalRecord.collection == "lojas",
        ).order_by(OperationalRecord.id)))

    def technical_action(self, action: str, project: str) -> bool:
        del project
        return any(
            scope.role in UNSCOPED_ROLES and action in self.grants[scope.role]
            for scope in self.scopes
        )

    def global_action(self, action: str) -> bool:
        return action in self.global_actions

    def any_action(self, action: str) -> bool:
        return action in self.global_actions or action in self.scoped_actions

    def scoped(self, action: str, project: str, sector: str = "", *, pole: str | None = None,
               role: Role | None = None) -> bool:
        del project
        if role is None and self.global_action(action):
            return True
        return any(
            (role is None or scope.role == role) and action in self.grants[scope.role] and (
                scope.role in GLOBAL_ROLES or
                scope.role in UNSCOPED_ROLES or
                (scope.role == "logistics" and (not scope.pole or (pole and scope.pole == pole))) or
                (scope.role == "production" and (
                    (not scope.pole and not scope.sector) or
                    (pole and scope.pole == pole and (not scope.sector or (sector and scope.sector == sector)))
                )) or
                (scope.role == "operator" and pole and scope.pole == pole and sector and scope.sector == sector)
            ) for scope in self.scopes
        )

    def available(self, action: str, shop: OperationalRecord, sector: str = "", item: str = "") -> bool:
        pole = self.routing.pole_for(shop.id, item, sector) if item else None
        return self.scoped(action, shop.id, sector, pole=pole)

    def catalogue_ids(self, action: str) -> set[UUID] | None:
        if self.global_action(action) or (action == "work.read" and self.global_action("library.read")):
            return None
        return set()

    def require_article_edit(self, article_id: UUID) -> None:
        del article_id
        if not (self.global_action("technical.edit") and (self.global_action("work.read") or self.global_action("library.read"))):
            raise forbidden()

    def drawing_allowed(self, document: Document) -> bool:
        del document
        return self.global_action("drawings.read")

    def awaiting_scope(self) -> bool:
        return not any(
            scope.role in GLOBAL_ROLES
            or scope.role in UNSCOPED_ROLES
            or scope.role in POLE_SCOPED_ROLES
            or scope.pole
            for scope in self.scopes
        )
