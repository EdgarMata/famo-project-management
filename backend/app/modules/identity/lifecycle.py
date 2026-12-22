"""Account retention and administrative changes under the shared access lock."""

from uuid import UUID

from sqlalchemy import case, cast, exists, func, select
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import ArticleRevision
from app.modules.identity.models import AuditEvent, AuthSession, UserAccount, UserInvitation
from app.modules.identity.permissions import PermissionChange, forbidden, lock_access_changes
from app.modules.identity.service import revoke_user_sessions
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.pilot import MarkEvent
from app.modules.lacoste.routing_config import OperationPole


def confirm_admin(db: Session, actor: UserAccount) -> None:
    lock_access_changes(db)
    if not db.scalar(select(UserAccount.is_superadmin & UserAccount.active).where(UserAccount.id == actor.id)):
        raise forbidden()


def lock_target(db: Session, actor: UserAccount, user_id: UUID) -> UserAccount:
    confirm_admin(db, actor)
    target = db.get(UserAccount, user_id, populate_existing=True, with_for_update=True)
    if target is None:
        raise AppError(status_code=404, code="user_not_found", message="Utilizador não encontrado.")
    if target.active and target.is_superadmin and not db.scalar(select(exists().where(
        UserAccount.id != user_id, UserAccount.active, UserAccount.is_superadmin,
    ))):
        raise AppError(status_code=409, code="last_superadmin", message="Tem de permanecer pelo menos um Superadmin ativo.")
    if target.id == actor.id:
        raise AppError(status_code=409, code="own_account", message="Não pode alterar a sua própria conta.")
    return target


def deletion_reason(db: Session, user: UserAccount) -> str | None:
    # Imported marks and shipments can name an author only inside nested JSON.
    def authored(data):
        return func.jsonb_path_query_array(data, cast('$.**.por', JSONPATH), type_=JSONB).contains([str(user.id)])

    return db.scalar(select(case(
        (exists().where(MarkEvent.actor_id == user.id), "Tem histórico de picagens."),
        (exists().where(OperationPole.assigned_by == user.id), "Atribuiu polos a operações."),
        (exists().where(PermissionChange.changed_by == user.id), "Alterou permissões."),
        (exists().where(
            (ArticleRevision.created_by == user.id) | (ArticleRevision.approved_by == user.id)
        ), "Tem histórico de revisões técnicas."),
        (exists().where(AuditEvent.actor_id == user.id), "Executou ações administrativas auditadas."),
        (exists().where(UserAccount.created_by == user.id), "Criou outras contas."),
        (exists().where(UserInvitation.accepted_user_id == user.id), "Aceitou um convite."),
        (exists().where(AuthSession.user_id == user.id), "Tem histórico de sessões."),
        (user.last_login_at is not None, "Já iniciou sessão."),
        (exists().where(authored(OperationalRecord.data)), "Tem registos de produção ou envios."),
        (exists().where(authored(MarkEvent.previous) | authored(MarkEvent.result)), "Consta da auditoria de picagens."),
    )))


def audit(db: Session, actor: UserAccount, target: UserAccount | UserInvitation,
          action: str, correlation_id: str) -> None:
    db.add(AuditEvent(actor_id=actor.id, entity_type=target.__tablename__, entity_id=target.id,
                      action=action, correlation_id=correlation_id))


def set_active(db: Session, actor: UserAccount, target: UserAccount, active: bool, correlation_id: str) -> None:
    if target.active != active:
        # Also invalidate sessions left by older versions when reactivating.
        revoke_user_sessions(db, user_id=target.id)
        target.active = active
        audit(db, actor, target, "reactivate" if active else "deactivate", correlation_id)


def delete_user(db: Session, actor: UserAccount, user_id: UUID, correlation_id: str) -> None:
    target = lock_target(db, actor, user_id)
    reason = deletion_reason(db, target)
    if reason:
        raise AppError(status_code=409, code="user_history", message=f"Não é possível apagar a conta. {reason}")
    audit(db, actor, target, "delete", correlation_id)
    db.delete(target)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "sqlstate", None) != "23503":
            raise
        raise AppError(status_code=409, code="user_history",
                       message="Há registos associados à conta. Mantenha-a desativada.") from exc
