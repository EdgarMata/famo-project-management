"""Manage the permission matrix and explicit pilot assignments."""

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.identity.lifecycle import confirm_admin, lock_target, set_active
from app.modules.identity.models import UserAccount
from app.modules.identity.permissions import (
    ACTIONS, ADMIN_MATRIX_ACTIONS, GLOBAL_ROLES, ROLES, UNSCOPED_ROLES, Assignment,
    OperationalAdmin, PermissionChange, ProjectPole, Role, RoleAssignment, RolePermission, editable_permission,
    forbidden, valid_pole,
)
from app.modules.lacoste.contract import check_id
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.routing_config import Routing


class MatrixCell(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role
    action: str = Field(max_length=40)
    allowed: bool
    previous: bool


class MatrixUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: list[MatrixCell] = Field(max_length=len(ROLES) * len(ACTIONS))


class UserAccessUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: bool | None = None
    assignments: list[Assignment] = Field(max_length=200)


class PoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pole: str = Field(max_length=64)


def matrix(db: Session) -> dict:
    values = {(row.role, row.action): row.allowed for row in db.scalars(select(RolePermission))}
    history = db.execute(select(PermissionChange, UserAccount.display_name).join(
        UserAccount, UserAccount.id == PermissionChange.changed_by,
    ).order_by(PermissionChange.changed_at.desc(), PermissionChange.id).limit(20))
    return {
        "roles": ROLES,
        "history": [
            {"id": change.id, "role": change.role, "action": change.action, "allowed": change.allowed,
             "changed_by": actor, "changed_at": change.changed_at.isoformat() + "Z"}
            for change, actor in history
        ],
        "actions": [
            {
                "key": key, "area": area, "label": label, "state": state,
                "editable_roles": [role for role in ROLES if editable_permission(key, role)],
                "allowed": {
                    role: role == "superadmin" or (role == "admin" and key in ADMIN_MATRIX_ACTIONS)
                    or (editable_permission(key, role) and values.get((role, key), False))
                    for role in ROLES
                },
            } for key, area, label, _, state in ACTIONS
        ],
    }


def update_matrix(db: Session, actor: UserAccount, payload: MatrixUpdate) -> dict:
    confirm_admin(db, actor)
    actions = {key for key, *_ in ACTIONS}
    seen = set()
    for change in payload.changes:
        key = (change.role, change.action)
        if not editable_permission(change.action, change.role):
            raise forbidden()
        if change.action not in actions or key in seen:
            raise AppError(status_code=422, code="invalid_permission", message="Permissão desconhecida ou repetida.")
        seen.add(key)
        current = db.get(RolePermission, key)
        if current is None or current.allowed != change.previous:
            raise AppError(status_code=409, code="matrix_changed", message="A matriz mudou. Volte a abrir e reveja as alterações.")
        if current.allowed != change.allowed:
            current.allowed = change.allowed
            db.add(PermissionChange(role=change.role, action=change.action, allowed=change.allowed, changed_by=actor.id))
    db.commit()
    return matrix(db)


def projects(db: Session) -> dict:
    poles = {row.project: row.pole for row in db.scalars(select(ProjectPole))}
    routing = Routing(db)
    return {
        "poles": {key: pole["name"] for key, pole in routing.poles.items() if pole["active"]},
        "projects": [{"id": shop.id, "name": shop.data.get("nome") or shop.id, "pole": poles.get(shop.id, "")}
                     for shop in db.scalars(select(OperationalRecord).where(
                         OperationalRecord.collection == "lojas",
                     ).order_by(OperationalRecord.id))],
        "sectors": {key: operation["name"] for key, operation in routing.operations.items()},
    }


def update_project_pole(db: Session, actor: UserAccount, project: str, payload: PoleUpdate) -> dict:
    confirm_admin(db, actor)
    if db.get(OperationalRecord, ("lojas", check_id(project))) is None:
        raise AppError(status_code=404, code="project_not_found", message="Projeto não encontrado.")
    entry = db.get(ProjectPole, project)
    if payload.pole and not valid_pole(payload.pole):
        raise AppError(status_code=422, code="invalid_pole", message="Use um identificador de polo com letras minúsculas, números e hífen.")
    if entry is not None and payload.pole != entry.pole and db.scalar(select(OperationalRecord.id).where(
        OperationalRecord.collection == "picagens",
        OperationalRecord.data["lojaId"].astext == project,
    ).limit(1)) is not None:
        raise AppError(status_code=409, code="project_with_marks",
                       message="O polo de um projeto com picagens gravadas não pode ser alterado.")
    if payload.pole:
        db.merge(ProjectPole(project=project, pole=payload.pole))
    elif entry is not None:
        db.delete(entry)
    db.commit()
    return projects(db)


def replace_user_assignments(db: Session, target: UserAccount, assignments: list[Assignment]) -> bool:
    keys = set()
    sectors = Routing(db).operations
    for scope in assignments:
        project, pole, sector = scope.project, scope.pole, scope.sector
        key = (scope.role, project, pole, sector)
        valid = (
            (scope.role in GLOBAL_ROLES and not (project or pole or sector)) or
            (scope.role in UNSCOPED_ROLES and not (project or pole or sector)) or
            (scope.role == "production" and not project and (
                (not pole and not sector) or (valid_pole(pole) and (not sector or sector in sectors))
            )) or
            (scope.role == "logistics" and not project and not sector and (not pole or valid_pole(pole))) or
            (scope.role == "operator" and not project and (
                (not pole and not sector) or (valid_pole(pole) and sector in sectors)
            ))
        )
        if not valid or key in keys:
            raise AppError(status_code=422, code="invalid_scope", message="Atribuição repetida ou âmbito inválido para o perfil.")
        keys.add(key)

    current = {
        (row.role, row.project, row.pole, row.sector)
        for row in db.scalars(select(RoleAssignment).where(RoleAssignment.user_id == target.id))
    }
    if target.is_superadmin:
        current.add(("superadmin", "", "", ""))
    if db.get(OperationalAdmin, target.id) is not None:
        current.add(("admin", "", "", ""))
    changed = current != keys
    if not changed:
        return False

    target.is_superadmin = ("superadmin", "", "", "") in keys
    operational_admin = db.get(OperationalAdmin, target.id)
    if ("admin", "", "", "") in keys:
        if operational_admin is None:
            db.add(OperationalAdmin(user_id=target.id))
    elif operational_admin is not None:
        db.delete(operational_admin)
    db.execute(delete(RoleAssignment).where(RoleAssignment.user_id == target.id))
    db.add_all(RoleAssignment(user_id=target.id, role=role, project=project, pole=pole, sector=sector)
               for role, project, pole, sector in keys if role not in GLOBAL_ROLES)
    return True


def update_user_access(db: Session, actor: UserAccount, user_id: UUID, payload: UserAccessUpdate,
                       correlation_id: str) -> UserAccount:
    target = lock_target(db, actor, user_id)
    if payload.active is not None:
        set_active(db, actor, target, payload.active, correlation_id)
    replace_user_assignments(db, target, payload.assignments)
    db.commit()
    return target
