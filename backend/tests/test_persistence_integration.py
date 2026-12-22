"""Real PostgreSQL integration tests for SQLAlchemy, sessions, transactions, readiness, privileges, and Alembic.

Executed against an isolated disposable PostgreSQL container when POSTGRES_HOST is set.
Uses exclusively temporary test-only SQL tables or migrations on disposable DBs.
"""

import os
import subprocess
from collections.abc import Iterator
from datetime import date
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from app.core.config import Settings
from app.db.engine import create_db_engine
from app.db.session import create_session_factory, transactional_session
from app.main import create_app
from app.modules.catalog.models import Article, Component, Material
from app.modules.identity.models import UserAccount
from app.modules.lacoste.contract import internal_id
from app.modules.lacoste.models import OperationalRecord

POSTGRES_INTEGRATION_ENABLED = bool(os.getenv("POSTGRES_HOST"))

pytestmark = pytest.mark.skipif(
    not POSTGRES_INTEGRATION_ENABLED,
    reason="Testes de integração PostgreSQL requerem POSTGRES_HOST configurado.",
)


def _build_migrator_env() -> dict[str, str]:
    """Return environment using dedicated migrator role when provided (falls back to runtime role)."""
    env = os.environ.copy()
    migrate_user = env.get("POSTGRES_MIGRATE_USER")
    migrate_password = env.get("POSTGRES_MIGRATE_PASSWORD")
    if migrate_user and migrate_password:
        env["POSTGRES_USER"] = migrate_user
        env["POSTGRES_PASSWORD"] = migrate_password
    return env


def _build_migrator_settings() -> Settings:
    env = _build_migrator_env()
    return Settings(
        postgres_host=env["POSTGRES_HOST"],
        postgres_port=int(env.get("POSTGRES_PORT", "5432")),
        postgres_db=env["POSTGRES_DB"],
        postgres_user=env["POSTGRES_USER"],
        postgres_password=env["POSTGRES_PASSWORD"],
    )


@pytest.fixture()
def pg_settings() -> Settings:
    """Load real disposable PostgreSQL runtime settings (`famo_app`) from container environment."""
    return Settings()


@pytest.fixture()
def pg_engine(pg_settings: Settings) -> Iterator[Engine]:
    """Create and dispose an isolated SQLAlchemy runtime engine for integration tests."""
    engine = create_db_engine(pg_settings)
    assert engine is not None
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture()
def pg_migrator_engine() -> Iterator[Engine]:
    """Create and dispose an isolated SQLAlchemy migrator engine for DDL setup/teardown."""
    engine = create_db_engine(_build_migrator_settings())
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


def test_session_lifecycle_commit_and_rollback(
    pg_engine: Engine,
    pg_migrator_engine: Engine,
) -> None:
    """Sessions must commit valid transactions, roll back on errors, and close cleanly under runtime role."""
    migrator_factory = create_session_factory(pg_migrator_engine)
    app_factory = create_session_factory(pg_engine)
    table_name = "_fam011c_tx_probe"

    try:
        with transactional_session(migrator_factory) as setup_session:
            setup_session.execute(
                text(
                    f"CREATE TABLE IF NOT EXISTS {table_name} "
                    "(id INTEGER PRIMARY KEY, label TEXT NOT NULL)"
                )
            )
            setup_session.execute(text(f"DELETE FROM {table_name}"))

        with transactional_session(app_factory) as session:
            session.execute(
                text(f"INSERT INTO {table_name} (id, label) VALUES (:id, :label)"),
                {"id": 1, "label": "committed"},
            )

        # Verify committed row is visible in a fresh session.
        read_session = app_factory()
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
            with transactional_session(app_factory) as session:
                session.execute(
                    text(f"INSERT INTO {table_name} (id, label) VALUES (:id, :label)"),
                    {"id": 2, "label": "must_rollback"},
                )
                raise RuntimeError("erro simulado")

        verify_session = app_factory()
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
        with transactional_session(migrator_factory) as cleanup_session:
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


def test_alembic_upgrade_downgrade_reupgrade_and_privilege_separation(
    pg_engine: Engine,
) -> None:
    """Alembic must upgrade to head, downgrade cleanly, re-upgrade, and respect role separation."""
    migrator_env = _build_migrator_env()

    def run_alembic(*args: str) -> str:
        result = subprocess.run(
            ["alembic", *args],
            capture_output=True,
            text=True,
            check=False,
            timeout=90,
            env=migrator_env,
        )
        assert result.returncode == 0, f"alembic {' '.join(args)} falhou: {result.stderr}"
        return result.stdout

    run_alembic("upgrade", "head")
    current_head = run_alembic("current")
    assert "20261222_0017" in current_head

    with pg_engine.connect() as conn:
        tables = {
            row[0]
            for row in conn.execute(
                text(
                    "SELECT tablename FROM pg_tables "
                    "WHERE schemaname = 'public' AND ((tablename LIKE 'pilot_%' OR tablename LIKE 'operation_%') "
                    "OR tablename IN ('user_account', 'auth_session', 'user_invitation', 'audit_event'))"
                )
            ).all()
        }
    assert tables == {
        "user_account", "auth_session", "user_invitation", "audit_event", "pilot_role_assignment",
        "pilot_project_pole", "pilot_role_permission", "pilot_permission_change", "pilot_mark_event",
        "operation_routing", "operation_pole", "pilot_operational_admin",
    }

    # Validate downgrade to baseline drops auth tables cleanly on disposable DB.
    run_alembic("downgrade", "20261205_0001")
    assert "20261205_0001" in run_alembic("current")
    with pg_engine.connect() as conn:
        remaining = conn.execute(
            text(
                "SELECT tablename FROM pg_tables "
                "WHERE schemaname = 'public' AND ((tablename LIKE 'pilot_%' OR tablename LIKE 'operation_%') "
                    "OR tablename IN ('user_account', 'auth_session', 'user_invitation', 'audit_event'))"
            )
        ).all()
    assert remaining == []

    # Validate downgrade to base and full re-upgrade to head.
    run_alembic("downgrade", "base")
    assert "20261205_0001" not in run_alembic("current").strip()

    # Simulate the upgrade of an installation with data at the invitation revision.
    run_alembic("upgrade", "20261213_0007")
    assert "20261213_0007" in run_alembic("current")
    article_id = internal_id("article", "artigo-migracao")
    component_id, operator_id = uuid4(), uuid4()
    with transactional_session(create_session_factory(pg_engine)) as session:
        session.execute(text(
            "INSERT INTO user_account (id, username, display_name, password_hash, is_superadmin) "
            "VALUES (:id, :username, :display_name, :password_hash, :is_superadmin)"
        ), [
            {"id": uuid4(), "username": "admin.migracao", "display_name": "Admin de ensaio",
             "password_hash": uuid4().hex, "is_superadmin": True},
            {"id": operator_id, "username": "operador.migracao", "display_name": "Operador de ensaio",
             "password_hash": uuid4().hex, "is_superadmin": False},
        ])
        session.execute(text(
            "INSERT INTO user_invitation (id, email, token_digest, issued_at, expires_at, "
            "accepted_at, accepted_user_id, delivery) VALUES "
            "(:id, :email, :digest, now(), now() + interval '1 day', now(), :user_id, 'sent')"
        ), {"id": uuid4(), "email": "migracao@example.test", "digest": uuid4().hex + uuid4().hex,
            "user_id": operator_id})
        session.execute(text(
            "INSERT INTO user_invitation (id, email, token_digest, issued_at, expires_at, delivery) "
            "VALUES (:id, :email, :digest, now(), now() + interval '1 day', 'sent')"
        ), {"id": uuid4(), "email": "pendente@example.test", "digest": uuid4().hex + uuid4().hex})
        # Insert only columns present in the old schema, not the current ORM's project_id.
        session.execute(Article.__table__.insert().values(
            id=article_id, lacoste_id="artigo-migracao", reference="MIGRACAO", name="Artigo de ensaio",
            category="Ensaio", description="", dimensions="", furniture_quantity=1, revision="A",
            updated_on=date(2026, 12, 13), assembly_steps=["montagem", "embalagem"],
            lacoste_data={"codigos": [{"uid": "peca-migracao", "processo": ["corte", "polimento"]}]},
        ))
        session.add_all([
            Component(
                id=component_id, article_id=article_id,
                material=Material(name="MDF de ensaio", cut_group="MDF", kind="mdf"),
                position=1, code="P1", notes="", quantity=1, final_length=250, final_width=200,
                final_thickness=18, cut_length=250, cut_width=200, cut_thickness=18, cnc_program="",
                cnc_module="", cnc=False, edge_c1="", edge_c2="", edge_l1="", edge_l2="", grain="",
                steps=["corte", "polimento"],
            ),
            OperationalRecord(
                collection="lojas", id="loja-migracao",
                data={"estado": "Em produção", "itens": [{"uid": "item-migracao", "artigoId": "artigo-migracao"}]},
            ),
            OperationalRecord(
                collection="picagens", id="loja-migracao~item-migracao~corte",
                data={"lojaId": "loja-migracao", "itemUid": "item-migracao", "artigoId": "artigo-migracao",
                      "setor": "corte", "atualizadoEm": "2026-12-13T10:00:00+00:00",
                      "comps": {"peca-migracao": {"em": "2026-12-13T10:00:00+00:00", "por": str(operator_id)}}},
            ),
        ])

    def preserved_rows() -> list[tuple[int, str]]:
        # Compare whole rows, including IDs and account hashes, without exposing their contents.
        with pg_engine.connect() as conn:
            return [tuple(conn.execute(text(
                f"SELECT count(*), md5(jsonb_agg(to_jsonb(row_data) ORDER BY id)::text) FROM {table} AS row_data"
            )).one()) for table in ("user_account", "catalog_article", "catalog_component", "lacoste_record")]

    before_upgrade = preserved_rows()
    assert [count for count, _ in before_upgrade] == [2, 1, 1, 2]
    for revision in ("20261213_0008", "20261213_0009", "20261213_0010", "20261214_0011", "20261214_0012"):
        run_alembic("upgrade", revision)
        assert revision in run_alembic("current")
        assert preserved_rows() == before_upgrade

    with pg_engine.connect() as conn:
        invitations_before = conn.execute(text(
            "SELECT count(*), md5(jsonb_agg(to_jsonb(row_data) ORDER BY id)::text) "
            "FROM user_invitation AS row_data"
        )).one()
        assert invitations_before[0] == 2
    run_alembic("upgrade", "20261218_0013")
    assert "20261218_0013" in run_alembic("current")
    run_alembic("upgrade", "head")
    assert "20261222_0017" in run_alembic("current")
    with pg_engine.connect() as conn:
        assert conn.execute(text(
            "SELECT revision_code, status FROM catalog_article_revision WHERE article_id = :article_id"
        ), {"article_id": article_id}).one() == ("A", "draft")
        article_hash = conn.execute(text(
            "SELECT md5(jsonb_agg(to_jsonb(row_data) - 'project_id' ORDER BY id)::text) "
            "FROM catalog_article AS row_data"
        )).scalar_one()
        assert article_hash == before_upgrade[1][1]
        assert conn.execute(text(
            "SELECT count(*) FROM user_account WHERE NOT must_change_password AND created_by IS NULL"
        )).scalar_one() == 2
        assert conn.execute(text(
            "SELECT email FROM user_account WHERE id = :id"
        ), {"id": operator_id}).scalar_one() == "migracao@example.test"
        digest = conn.execute(text(
            "SELECT md5(jsonb_agg(to_jsonb(row_data) - ARRAY['email', 'created_by', 'must_change_password'] "
            "ORDER BY id)::text) FROM user_account AS row_data"
        )).scalar_one()
        assert digest == before_upgrade[0][1]
        assert conn.execute(text(
            "SELECT count(*), md5(jsonb_agg(to_jsonb(row_data) ORDER BY id)::text) "
            "FROM user_invitation AS row_data"
        )).one() == invitations_before

    with pg_engine.connect() as conn:
        captured = conn.execute(text(
            "SELECT work.data->'itens'->0 AS item, captured.snapshot "
            "FROM lacoste_record AS work JOIN catalog_legacy_snapshot AS captured "
            "ON captured.id = (work.data->'itens'->0->>'legacySnapshotId')::uuid "
            "WHERE work.id = 'loja-migracao'"
        )).one()
        assert captured.item["uid"] == "item-migracao"
        assert "revisionId" not in captured.item
        assert captured.snapshot["workspace"]["codigos"][0]["uid"] == "peca-migracao"
        assert captured.snapshot["article"]["id"] == str(article_id)
        assert conn.execute(text(
            "SELECT data->'comps'->'peca-migracao'->>'por' FROM lacoste_record "
            "WHERE collection='picagens' AND id='loja-migracao~item-migracao~corte'"
        )).scalar_one() == str(operator_id)
        assert conn.execute(text("SELECT count(*) FROM pilot_operational_admin")).scalar_one() == 0
        assert {role: allowed for role, allowed in conn.execute(text(
            "SELECT role, allowed FROM pilot_role_permission WHERE action = 'marks.record_all'"
        ))} == {
            "superadmin": True, "admin": True, "manager": False, "technical": False,
            "production": True, "operator": False, "logistics": False, "installation": False, "viewer": False,
        }
        assert conn.execute(text(
            "SELECT user_id, role, project, pole, sector FROM pilot_role_assignment"
        )).one() == (operator_id, "operator", "", "", "")
        assert conn.execute(text("SELECT count(*) FROM operation_pole")).scalar_one() == 0

    # When distinct migrator/app roles are active (as in Compose & CI), confirm runtime role has no DDL.
    if (
        os.getenv("POSTGRES_MIGRATE_USER")
        and os.getenv("POSTGRES_MIGRATE_USER") != os.getenv("POSTGRES_USER")
    ):
        with pg_engine.connect() as conn:
            has_create = conn.execute(
                text("SELECT has_schema_privilege(current_user, 'public', 'CREATE')")
            ).scalar_one()
            assert has_create is False

            with pytest.raises(ProgrammingError):
                conn.execute(text("CREATE TABLE _unauthorized_ddl_probe (id INT)"))
                conn.commit()
            conn.rollback()

            with pytest.raises(ProgrammingError):
                conn.execute(text("ALTER TABLE user_account ADD COLUMN _bad TEXT"))
                conn.commit()
            conn.rollback()
