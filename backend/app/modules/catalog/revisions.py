"""Revision lifecycle and guards shared by all catalogue write paths."""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog import bom
from app.modules.catalog.models import Article, ArticleRevision, Blob, LegacyArticleSnapshot, LegacySnapshotDocument, RevisionDocument
from app.modules.catalog.schemas import ArticleRead
from app.modules.lacoste.models import OperationalRecord


def validate_project(db: Session, project_id: str | None) -> None:
    if project_id is not None and db.get(OperationalRecord, ("lojas", project_id)) is None:
        raise AppError(status_code=422, code="project_not_found", message="Projeto não encontrado.")


def initial_draft(db: Session, article: Article, actor_id: UUID | None) -> None:
    db.add(ArticleRevision(
        article_id=article.id, revision_code=article.revision.strip() or "R0",
        status="draft", created_by=actor_id,
    ))


def ensure_editable(db: Session, article_id: UUID) -> None:
    draft = db.scalar(select(ArticleRevision.id).where(
        ArticleRevision.article_id == article_id, ArticleRevision.status == "draft"
    ))
    if draft is None:
        raise AppError(
            status_code=409, code="revision_immutable",
            message="A revisão aprovada é imutável. Crie uma nova revisão para editar.",
        )


def ensure_deletable(db: Session, article_id: UUID) -> None:
    approved = db.scalar(select(ArticleRevision.id).where(
        ArticleRevision.article_id == article_id, ArticleRevision.status.in_(("approved", "obsolete"))
    ).limit(1))
    if approved is not None:
        raise AppError(
            status_code=409, code="revision_history_exists",
            message="Não é possível apagar um artigo com revisões aprovadas.",
        )


def list_revisions(db: Session, article_id: UUID) -> list[ArticleRevision]:
    return list(db.scalars(
        select(ArticleRevision).where(ArticleRevision.article_id == article_id)
        .order_by(ArticleRevision.created_at, ArticleRevision.id)
    ))


def find_revision(db: Session, article_id: UUID, revision_id: UUID) -> ArticleRevision:
    revision = db.scalar(select(ArticleRevision).where(
        ArticleRevision.id == revision_id, ArticleRevision.article_id == article_id
    ))
    if revision is None:
        raise AppError(status_code=404, code="revision_not_found", message="Revisão não encontrada.")
    return revision


def create_draft(db: Session, article_id: UUID, revision_code: str, actor_id: UUID) -> ArticleRevision:
    from app.modules.catalog.service import find_article
    from app.modules.lacoste.service import lock_workspace

    lock_workspace(db)
    article = find_article(db, article_id, lock=True)
    revisions = list_revisions(db, article_id)
    if any(row.status == "draft" for row in revisions):
        raise AppError(status_code=409, code="draft_exists", message="Já existe uma revisão em rascunho.")
    if any(row.revision_code == revision_code for row in revisions):
        raise AppError(status_code=409, code="revision_code_exists", message="O código da revisão já existe.")
    previous = next((row for row in revisions if row.status == "approved"), None)
    if previous is None:
        raise AppError(status_code=409, code="revision_not_approved", message="Não existe revisão aprovada.")
    previous_lines = bom.lines_for(db, previous.id)
    article.revision = revision_code
    revision = ArticleRevision(
        article_id=article.id, revision_code=revision_code, status="draft",
        supersedes_id=previous.id, created_by=actor_id,
        # Keep an explicitly saved empty tree empty in the successor.
        bom_version=int(previous.bom_version > 0 and not previous_lines),
    )
    db.add(revision)
    db.flush()
    bom.insert_lines(db, revision.id, previous_lines)
    db.commit()
    db.refresh(revision)
    return revision


def approve(db: Session, article_id: UUID, revision_id: UUID, actor_id: UUID,
            bom_version: int = 0) -> ArticleRevision:
    from app.modules.catalog.service import find_article
    from app.modules.lacoste.service import lock_workspace

    lock_workspace(db)
    article = find_article(db, article_id, lock=True)
    revision = find_revision(db, article_id, revision_id)
    if revision.status != "draft":
        raise AppError(status_code=409, code="revision_not_draft", message="A revisão não está em rascunho.")
    bom.check_version(revision, bom_version)
    bom.resolve(db, revision, bom.lines_for(db, revision.id))
    revision.snapshot = article_snapshot(db, article)
    revision.status = "approved"
    revision.approved_by = actor_id
    revision.approved_at = datetime.now(UTC)
    for document in article.documents:
        db.add(RevisionDocument(revision_id=revision.id, blob_id=document.id))
    if revision.supersedes_id is not None:
        previous = find_revision(db, article_id, revision.supersedes_id)
        if previous.status != "approved":
            raise AppError(status_code=409, code="revision_conflict", message="A revisão anterior foi alterada.")
        previous.status = "obsolete"
    db.commit()
    db.refresh(revision)
    return revision


def article_snapshot(db: Session, article: Article) -> dict:
    from app.modules.lacoste.catalogue import exchange_article

    blobs = {blob.id: blob for blob in db.scalars(select(Blob).where(
        Blob.id.in_([document.id for document in article.documents])
    ))}
    return {
        "article": ArticleRead.model_validate(article).model_dump(mode="json"),
        "workspace": exchange_article(article, blobs),
    }


def capture_legacy_article(db: Session, article: Article) -> UUID:
    saved = LegacyArticleSnapshot(article_id=article.id, snapshot=article_snapshot(db, article))
    db.add(saved)
    db.flush()
    db.add_all(LegacySnapshotDocument(snapshot_id=saved.id, blob_id=doc.id) for doc in article.documents)
    return saved.id


def historical_article(db: Session, item: dict) -> dict | None:
    revision_key = item.get("revisionId")
    legacy_key = item.get("legacySnapshotId")
    key = revision_key or legacy_key
    if key is None:
        return None
    from app.modules.lacoste.contract import check_id, internal_id

    try:
        snapshot_id = UUID(check_id(key))
    except ValueError as error:
        raise AppError(status_code=422, code="invalid_project_revision", message="Revisão do projeto inválida.") from error
    article_id = internal_id("article", check_id(item.get("artigoId")))
    saved = db.get(ArticleRevision if revision_key else LegacyArticleSnapshot, snapshot_id)
    if (revision_key and legacy_key or saved is None or saved.article_id != article_id
            or saved.snapshot is None
            or isinstance(saved, ArticleRevision) and saved.status not in {"approved", "obsolete"}):
        raise AppError(status_code=422, code="invalid_project_revision",
                       message="A versão técnica associada a esta linha está indisponível.")
    return saved.snapshot
