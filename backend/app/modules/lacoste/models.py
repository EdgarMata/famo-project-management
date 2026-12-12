from sqlalchemy import CheckConstraint, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class OperationalRecord(Base):
    """Preserve the shop, production marks and shipment documents of the source format."""

    __tablename__ = "lacoste_record"
    __table_args__ = (
        CheckConstraint("collection IN ('lojas', 'picagens', 'envios')", name="collection_known"),
    )

    collection: Mapped[str] = mapped_column(String(16), primary_key=True)
    id: Mapped[str] = mapped_column(String(500), primary_key=True)
    data: Mapped[dict] = mapped_column(JSONB)
