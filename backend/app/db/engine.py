"""Synchronous SQLAlchemy 2.x engine management and read-only readiness probe."""

import logging

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings

logger = logging.getLogger("app.db")


def create_db_engine(settings: Settings) -> Engine | None:
    """Create a pooled SQLAlchemy engine when PostgreSQL settings are configured."""
    if not settings.is_database_configured:
        return None

    url = settings.build_sqlalchemy_url()
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout_seconds,
        pool_recycle=settings.db_pool_recycle_seconds,
        connect_args={
            "connect_timeout": settings.db_connect_timeout_seconds,
            "options": "-c timezone=UTC",
        },
    )


def check_database_readiness(engine: Engine, timeout_seconds: int = 3) -> bool:
    """Verify PostgreSQL connectivity via read-only SELECT 1 with bounded timeout.

    Never performs write operations and never logs credentials or connection strings.
    """
    statement_timeout_ms = max(1, timeout_seconds) * 1000
    try:
        with engine.connect() as connection:
            connection.execute(
                text("SELECT set_config('statement_timeout', :timeout_ms, true)"),
                {"timeout_ms": str(statement_timeout_ms)},
            )
            result = connection.execute(text("SELECT 1")).scalar_one()
            return result == 1
    except SQLAlchemyError as exc:
        logger.warning(
            "Falha na verificação de disponibilidade PostgreSQL (%s).",
            type(exc).__name__,
            extra={"error_code": "database_unavailable"},
        )
        return False
