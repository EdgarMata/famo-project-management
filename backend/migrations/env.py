"""Alembic migration environment integrated with SQLAlchemy metadata and Settings."""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.core.config import Settings
from app.db.base import Base
from app.modules.catalog import models as _catalog_models  # noqa: F401
from app.modules.identity import models as _identity_models  # noqa: F401

from app.modules.lacoste import models as _lacoste_models  # noqa: F401
from app.modules.lacoste import project_types as _project_type_models  # noqa: F401
from app.modules.lacoste import routing_config as _routing_models  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _resolve_database_url():
    settings = Settings()
    if not settings.is_database_configured:
        raise RuntimeError(
            "Configuração PostgreSQL em falta para executar migrações Alembic "
            "(defina POSTGRES_HOST, POSTGRES_DB, POSTGRES_USER e POSTGRES_PASSWORD)."
        )
    return settings.build_sqlalchemy_url(), settings.db_connect_timeout_seconds


def run_migrations_offline() -> None:
    """Run migrations in offline SQL generation mode."""
    url, _ = _resolve_database_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against a live PostgreSQL database."""
    url, connect_timeout = _resolve_database_url()
    connectable = create_engine(
        url,
        poolclass=pool.NullPool,
        connect_args={
            "connect_timeout": connect_timeout,
            "options": "-c timezone=UTC",
        },
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            compare_server_default=True,
        )

        with context.begin_transaction():
            context.run_migrations()

    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
