"""A draft owns its occurrences. Linked subtrees belong to immutable revisions."""

from decimal import Decimal, InvalidOperation
from graphlib import CycleError, TopologicalSorter
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import Article, ArticleRevision, BomLine
from app.modules.catalog.schemas import ArticleRead, BomRead, BomWrite, Branch, Occurrence, TemplateOccurrence


def invalid(message: str) -> AppError:
    return AppError(status_code=422, code="invalid_bom", message=message)


def check_version(revision: ArticleRevision, expected: int) -> None:
    if revision.bom_version != expected:
        raise AppError(status_code=409, code="bom_conflict",
                       message="A BOM foi alterada noutra sessão. Recarregue antes de continuar.")


def grouped_lines(db: Session, ids: set[UUID] | None = None) -> dict[UUID, list[Occurrence]]:
    query = select(BomLine).order_by(BomLine.revision_id, BomLine.position)
    if ids is not None:
        query = query.where(BomLine.revision_id.in_(ids))
    grouped: dict[UUID, list[Occurrence]] = {}
    for row in db.scalars(query):
        grouped.setdefault(row.revision_id, []).append(Occurrence.model_validate(row))
    return grouped


def lines_for(db: Session, revision_id: UUID) -> list[Occurrence]:
    return grouped_lines(db, {revision_id}).get(revision_id, [])


def insert_lines(db: Session, revision_id: UUID, lines: list[Occurrence]) -> None:
    db.add_all(BomLine(revision_id=revision_id, position=i, **line.model_dump()) for i, line in enumerate(lines))


def validate_tree(lines: list[Occurrence]) -> None:
    by_id = {line.id: line for line in lines}
    if len(by_id) != len(lines):
        raise invalid("Identificador de ocorrência repetido.")
    parents = TopologicalSorter()
    for line in lines:
        if line.parent_id is None:
            continue
        parent = by_id.get(line.parent_id)
        if not parent or parent.kind != "assembly" or parent.child_revision_id:
            raise invalid("O destino tem de ser um conjunto interno da mesma revisão.")
        parents.add(line.id, line.parent_id)
    try:
        parents.prepare()
    except CycleError as error:
        raise invalid("A árvore contém um ciclo.") from error


def resolve(db: Session, revision: ArticleRevision, lines: list[Occurrence]) -> BomRead:
    """Load each linked revision once, even when it occurs on multiple paths."""
    validate_tree(lines)
    project = db.scalar(select(Article.project_id).where(Article.id == revision.article_id))
    branches: dict[UUID, Branch] = {}
    identities = {}
    pending = lines
    while pending:
        links = [line for line in pending if line.child_revision_id]
        unseen = {line.child_revision_id for line in links} - branches.keys()
        pending = []
        if unseen:
            nested = grouped_lines(db, unseen)
            query = (select(ArticleRevision, Article.project_id)
                     .join(Article, Article.id == ArticleRevision.article_id)
                     .where(ArticleRevision.id.in_(unseen)))
            for child, scope in db.execute(query):
                if child.article_id == revision.article_id:
                    raise invalid("A ligação criaria um ciclo entre artigos.")
                if scope is not None and scope != project:
                    raise invalid("O componente pertence a outro âmbito de projeto.")
                if child.status == "draft" or not child.snapshot:
                    raise invalid("Escolha uma revisão aprovada ou histórica da Biblioteca.")
                identities[child.id] = child.snapshot["article"]
                children = nested.get(child.id, [])
                branches[child.id] = Branch(article_id=child.article_id, revision_code=child.revision_code,
                                            project_id=scope, lines=children)
                pending.extend(children)
        for line in links:
            key = line.child_revision_id
            if key not in branches:
                raise invalid("Revisão ligada inexistente.")
            if branches[key].lines and line.kind != "assembly":
                raise invalid("Uma revisão com descendentes deve ser ligada como conjunto.")
            source = identities[key]
            if (line.reference, line.name) != (source["reference"], source["name"]):
                raise invalid("A referência e a designação devem corresponder à revisão escolhida.")
    return BomRead(version=revision.bom_version, lines=lines, branches=branches)


def _legacy_number(value: object) -> Decimal | None:
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except InvalidOperation:
        return None
    return number if number.is_finite() and 0 < number <= 2147483647 else None


def _legacy_integer(value: object) -> int | None:
    number = _legacy_number(value)
    return int(number) if number is not None and number == number.to_integral_value() else None


def _template(article: ArticleRead, workspace: dict) -> list[TemplateOccurrence]:
    rows = workspace.get("codigos")
    if not isinstance(rows, list):
        rows = []
    furniture = _legacy_integer(workspace.get("qtdMoveis", article.furniture_quantity))
    result = []
    for index, component in enumerate(article.components):
        raw = rows[index] if index < len(rows) and isinstance(rows[index], dict) else {}
        quantity = _legacy_number(raw.get("qtd", component.quantity))
        per_parent = int(quantity / furniture) if quantity is not None and furniture and quantity % furniture == 0 else None
        material = str(raw.get("grupo") or raw.get("placa") or component.material.cut_group).strip()
        hardware = material.casefold() in {"ferragem", "ferragens"}
        result.append(TemplateOccurrence(
            id=component.id,
            kind="hardware" if hardware else "part",
            name=component.code.strip() or component.notes.strip()[:180] or f"Componente {index + 1}",
            reference=component.code,
            material=component.material.name[:140],
            finish=str(raw.get("acabamento") or "")[:140],
            quantity=per_parent,
            cut_length=None if hardware else _legacy_integer(raw.get("cc", component.cut_length)),
            cut_width=None if hardware else _legacy_integer(raw.get("lc", component.cut_width)),
            cut_thickness=None if hardware else _legacy_integer(raw.get("ec", component.cut_thickness)),
        ))
    return result


def read(db: Session, revision: ArticleRevision, article: ArticleRead) -> BomRead:
    lines = lines_for(db, revision.id)
    if lines or revision.bom_version:
        return resolve(db, revision, lines)
    if revision.snapshot is not None:
        source = ArticleRead.model_validate(revision.snapshot["article"])
        workspace = revision.snapshot.get("workspace") or {}
    else:
        source = article
        workspace = db.scalar(select(Article.lacoste_data).where(Article.id == article.id)) or {}
    template = _template(source, workspace)
    return BomRead(version=revision.bom_version, lines=template, branches={}, template=bool(template))


def save(db: Session, revision: ArticleRevision, payload: BomWrite) -> BomRead:
    if revision.status != "draft":
        raise AppError(status_code=409, code="revision_immutable", message="Só pode editar o rascunho.")
    check_version(revision, payload.version)
    result = resolve(db, revision, payload.lines)
    db.execute(delete(BomLine).where(BomLine.revision_id == revision.id))
    insert_lines(db, revision.id, payload.lines)
    revision.bom_version += 1
    result.version = revision.bom_version
    db.commit()
    return result
