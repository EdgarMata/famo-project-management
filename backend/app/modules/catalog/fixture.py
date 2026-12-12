"""Deterministic synthetic specimen. No production imports or external files."""

from datetime import date
from pathlib import Path
from struct import pack
from tempfile import NamedTemporaryFile
from uuid import NAMESPACE_URL, UUID, uuid5
import zlib

from sqlalchemy import text

from app.core.config import Settings
from app.db.engine import create_db_engine
from app.db.session import create_session_factory, transactional_session
from app.modules.catalog.models import Article, Blob, Component, Document, Material


def fixture_id(name: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"urn:famo:test:016a:{name}")


def synthetic_pdf(label: str, width: int, height: int) -> bytes:
    stream = (
        "0.1 0.3 0.25 RG 2 w 70 92 430 245 re S 70 92 m 500 337 l S "
        "70 337 m 500 92 l S 0.1 0.3 0.25 rg "
        "BT /F1 23 Tf 70 401 Td (FAM-016A - DESENHO SINTETICO) Tj "
        f"/F1 14 Tf 0 -33 Td ({label}) Tj 0 -315 Td ({width} x {height} mm | ENSAIO) Tj ET"
    ).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 460] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    content = bytearray(b"%PDF-1.4\n")
    offsets = []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(content))
        content.extend(f"{index} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(content)
    content.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        content.extend(f"{offset:010d} 00000 n \n".encode())
    content.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(content)


def synthetic_thumbnail() -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return pack("!I", len(data)) + tag + data + pack("!I", zlib.crc32(tag + data))

    background = bytes((236, 243, 237))
    border = bytes((27, 85, 65))
    panel = bytes((167, 193, 176))
    rows = bytearray()
    for y in range(120):
        rows.append(0)
        for x in range(180):
            pixel = background
            if 30 <= x <= 149 and 22 <= y <= 97:
                pixel = border if x in (30, 31, 89, 90, 148, 149) or y in (22, 23, 96, 97) else panel
            rows.extend(pixel)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", pack("!IIBBBBB", 180, 120, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


def assets() -> list[tuple[str, str, str | None, str, str, bytes]]:
    return [
        ("thumb", "thumbnail", None, "folder.png", "image/png", synthetic_thumbnail()),
        ("general", "general", None, "10. Vista geral.pdf", "application/pdf",
         synthetic_pdf("Vista geral - FAM016A-001", 800, 420)),
        ("assembly", "general", None, "11. Vista de montagem.pdf", "application/pdf",
         synthetic_pdf("Vista de montagem - FAM016A-001", 800, 420)),
        ("lateral", "component", "LAT-01", "03.4 LAT-01.pdf", "application/pdf",
         synthetic_pdf("LAT-01 - Lateral", 600, 400)),
        ("base", "component", "BAS-01", "03.4 BAS-01.pdf", "application/pdf",
         synthetic_pdf("BAS-01 - Base", 760, 400)),
    ]


def _write_asset(path: Path, data: bytes) -> None:
    with NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(data)
            handle.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def seed_catalogue(settings: Settings) -> None:
    if settings.app_env == "production":
        raise RuntimeError("A amostra de ensaio só pode ser provisionada fora de produção.")
    engine = create_db_engine(settings)
    if engine is None:
        raise RuntimeError("A amostra requer uma base de dados PostgreSQL.")
    root = Path(settings.document_storage_path)
    root.mkdir(parents=True, exist_ok=True)
    article_id = fixture_id("article")
    material_id = fixture_id("material")
    try:
        with transactional_session(create_session_factory(engine)) as db:
            db.execute(text("SELECT pg_advisory_xact_lock(160012)"))
            if db.get(Article, article_id) is None:
                db.add(Article(
                    id=article_id, reference="FAM016A-001", name="Armário de ensaio",
                    category="Mobiliário", description="Amostra sintética para consulta.",
                    dimensions="800 × 420 × 600 mm", furniture_quantity=1,
                    list_date=date(2026, 12, 12), updated_on=date(2026, 12, 12), revision="01",
                    assembly_steps=["montagem", "embalagem"],
                ))
                db.add(Material(
                    id=material_id, name="Melamina 19 mm",
                    cut_group="Painel de ensaio · Melamina 19 mm", kind="Melamina",
                ))
                db.flush()
                for position, (code, notes, qty, length) in enumerate(
                    [("LAT-01", "Lateral de ensaio", 2, 600), ("BAS-01", "Base de ensaio", 1, 760)], 1
                ):
                    db.add(Component(
                        id=fixture_id(code), article_id=article_id, material_id=material_id,
                        position=position, code=code, notes=notes, quantity=qty,
                        final_length=length, final_width=400, final_thickness=19,
                        cut_length=length + 2, cut_width=402, cut_thickness=19,
                        cnc_program=f"TESTE-{code}", cnc_module="BIESSE", cnc=True,
                        edge_c1="1", edge_c2="1", edge_l1="1", edge_l2="", grain="C",
                        steps=["corte", "orlagem", "maquinacao"],
                    ))
                db.flush()
            for position, (key, kind, component, name, media_type, data) in enumerate(assets()):
                doc_id = fixture_id(key)
                path = root / str(doc_id)
                if not path.exists():
                    _write_asset(path, data)
                if db.get(Blob, doc_id) is None:
                    db.add(Blob(id=doc_id))
                    db.flush()
                if db.get(Document, (article_id, doc_id)) is None:
                    db.add(Document(
                        id=doc_id, article_id=article_id, position=position, kind=kind, name=name,
                        media_type=media_type, component_id=fixture_id(component) if component else None,
                    ))
    finally:
        engine.dispose()
