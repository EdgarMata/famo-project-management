"""Real PostgreSQL integration tests for SQLAlchemy, sessions, transactions, readiness, and Alembic.

Executed against an isolated disposable PostgreSQL container when POSTGRES_HOST is set.
Uses exclusively temporary test-only SQL tables — no business entities are added to the app schema.
"""

import os
import subprocess
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.core.config import Settings
from app.db.engine import create_db_engine
from app.db.session import create_session_factory, transactional_session
from app.main import create_app

POSTGRES_INTEGRATION_ENABLED = bool(os.getenv("POSTGRES_HOST"))

pytestmark = pytest.mark.skipif(
    not POSTGRES_INTEGRATION_ENABLED,
    reason="Testes de integração PostgreSQL requerem POSTGRES_HOST configurado.",
)


@pytest.fixture()
def pg_settings() -> Settings:
    """Load real disposable PostgreSQL settings from container environment."""
    return Settings()


@pytest.fixture()
def pg_engine(pg_settings: Settings) -> Iterator[Engine]:
    """Create and dispose an isolated SQLAlchemy engine for integration tests."""
    engine = create_db_engine(pg_settings)
    assert engine is not None
    try:
        yield engine
    finally:
        engine.dispose()


def test_real_postgresql_connection_role_encoding_and_timezone(pg_engine: Engine) -> None:
    """App user must connect to PostgreSQL without superuser privileges, in UTF-8 and UTC."""
    with pg_engine.connect() as conn:
        assert conn.execute(text("SELECT 1")).scalar_one() == 1
        encoding = conn.execute(text("SHOW server_encoding")).scalar_one()
        timezone = conn.execute(text("SHOW TIME ZONE")).scalar_one()
        role_row = conn.execute(
            text(
                "SELECT rolname, rolsuper, rolcreatedb, rolcreaterole "
                "FROM pg_roles WHERE rolname = current_user"
            )
        ).one()

    assert encoding == "UTF8"
    assert timezone == "UTC"
    assert role_row.rolsuper is False
    assert role_row.rolcreatedb is False
    assert role_row.rolcreaterole is False


def test_session_lifecycle_commit_and_rollback(pg_engine: Engine) -> None:
    """Sessions must commit valid transactions, roll back on errors, and close cleanly."""
    session_factory = create_session_factory(pg_engine)
    table_name = "_fam011c_tx_probe"

    try:
        with transactional_session(session_factory) as session:
            session.execute(
                text(f"CREATE TABLE IF NOT EXISTS {table_name} (id INTEGER PRIMARY KEY, label TEXT NOT NULL)")
            )
            session.execute(text(f"DELETE FROM {table_name}"))
            session.execute(
                text(f"INSERT INTO {table_name} (id, label) VALUES (:id, :label)"),
                {"id": 1, "label": "committed"},
            )

        # Verify committed row is visible in a fresh session.
        read_session = session_factory()
        try:
            count = read_session.execute(
                text(f"SELECT COUNT(*) FROM {table_name} WHERE id = 1 AND label = 'committed'")
            ).scalar_one()
            assert count == 1
        finally:
            read_session.close()
        assert read_session.in_transaction() is False

        # Trigger an exception mid-transaction and confirm rollback leaves table unchanged.
        with pytest.raises(RuntimeError, match="erro simulado"):
            with transactional_session(session_factory) as session:
                session.execute(
                    text(f"INSERT INTO {table_name} (id, label) VALUES (:id, :label)"),
                    {"id": 2, "label": "must_rollback"},
                )
                raise RuntimeError("erro simulado")

        verify_session = session_factory()
        try:
            rolled_back_count = verify_session.execute(
                text(f"SELECT COUNT(*) FROM {table_name} WHERE id = 2")
            ).scalar_one()
            total_count = verify_session.execute(
                text(f"SELECT COUNT(*) FROM {table_name}")
            ).scalar_one()
            assert rolled_back_count == 0
            assert total_count == 1
        finally:
            verify_session.close()
    finally:
        with transactional_session(session_factory) as cleanup_session:
            cleanup_session.execute(text(f"DROP TABLE IF EXISTS {table_name}"))


def test_readiness_endpoint_with_real_postgresql_available(pg_settings: Settings) -> None:
    """GET /ready must return HTTP 200 with database=ok and no pending_integrations."""
    app = create_app(pg_settings)
    with TestClient(app) as test_client:
        health_response = test_client.get("/health")
        assert health_response.status_code == 200
        assert health_response.json() == {"status": "ok"}

        ready_response = test_client.get("/ready")
        assert ready_response.status_code == 200
        body = ready_response.json()
        assert body == {
            "status": "ready",
            "checks": {
                "application": "ok",
                "configuration": "ok",
                "database": "ok",
            },
        }
        assert "pending_integrations" not in body


def test_alembic_upgrade_current_downgrade_and_reupgrade() -> None:
    """Alembic baseline migration must upgrade, report current, downgrade, and re-upgrade cleanly."""

    def run_alembic(*args: str) -> str:
        result = subprocess.run(
            ["alembic", *args],
            capture_output=True,
            text=True,
            check=False,
            timeout=30,
        )
        assert result.returncode == 0, f"alembic {' '.join(args)} falhou: {result.stderr}"
        return result.stdout

    run_alembic("upgrade", "head")
    current_head = run_alembic("current")
    assert "20261205_0001" in current_head

    run_alembic("downgrade", "base")
    current_base = run_alembic("current").strip()
    assert "20261205_0001" not in current_base

    run_alembic("upgrade", "head")
    current_reupgraded = run_alembic("current")
    assert "20261205_0001" in current_reupgraded
