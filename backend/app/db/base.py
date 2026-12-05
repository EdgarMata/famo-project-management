"""Central SQLAlchemy Declarative Base and naming/type conventions (DATA_MODEL.md)."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import DateTime, MetaData, Numeric
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import DeclarativeBase

# Explicit deterministic constraint naming convention for reproducible Alembic migrations.
NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Central Declarative Base enforcing project-wide persistence conventions.

    Conventions aligned with docs/DATA_MODEL.md:
    - Tables and columns in English snake_case.
    - Opaque UUID primary keys (PG_UUID with as_uuid=True).
    - Timezone-aware UTC timestamps (DateTime(timezone=True)).
    - Fixed-precision decimals for quantities and dimensions (never float).
    """

    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {
        UUID: PG_UUID(as_uuid=True),
        datetime: DateTime(timezone=True),
        Decimal: Numeric(18, 4),
    }
