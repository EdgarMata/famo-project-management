"""Private file storage shared by multiple article drawing links."""

import logging
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.catalog.models import Blob, Document, LegacySnapshotDocument, RevisionDocument

logger = logging.getLogger("app.catalog")
MAX_DRAWING_BYTES = 20 * 1024 * 1024


def drawing_media_type(data: bytes) -> str:
    if data.startswith(b"%PDF"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise AppError(status_code=415, code="unsupported_type", message="formato não suportado")


def write_asset(path: Path, data: bytes) -> None:
    with NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(data)
            handle.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def historic_document(blob_id):
    return (
        select(RevisionDocument.blob_id).where(RevisionDocument.blob_id == blob_id).exists()
        | select(LegacySnapshotDocument.blob_id).where(LegacySnapshotDocument.blob_id == blob_id).exists()
    )


def collect_unused_files(db: Session, root: Path) -> None:
    """Remove unreferenced files after their catalogue changes have committed."""
    used = select(Document.id).where(Document.id == Blob.id).exists()
    historical = historic_document(Blob.id)
    orphan_ids = db.scalars(select(Blob.id).where(~used, ~historical, or_(Blob.retain_until.is_(None), Blob.retain_until <= func.now())).order_by(Blob.id)).all()
    for asset_id in orphan_ids:
        blob = db.scalar(select(Blob).where(Blob.id == asset_id).with_for_update())
        if blob is None or (blob.retain_until and blob.retain_until > datetime.now(UTC)):
            continue
        if db.scalar(select(Document.id).where(Document.id == asset_id).limit(1)) is not None:
            continue
        if db.scalar(select(historic_document(asset_id))):
            continue
        try:
            (root / str(asset_id)).unlink(missing_ok=True)
        except OSError:
            # Keep its record so a later deletion can retry the cleanup.
            logger.warning("Não foi possível remover um ficheiro de desenho sem referências.", exc_info=True)
        else:
            db.delete(blob)
    db.commit()
