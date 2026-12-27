"""Real PostgreSQL integration tests for FAM-013A authentication, sessions, CSRF, rate limiting, and CLI.

Executed against an isolated disposable PostgreSQL 16 container when POSTGRES_HOST is set.
Never touches the permanent development database or real user credentials.
"""

from datetime import UTC, datetime, timedelta
import io
import json
import logging
import os
import subprocess
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from email.message import EmailMessage
from smtplib import SMTPException
from threading import Barrier, Event
from uuid import UUID, uuid4

from fastapi import Depends
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import Engine, delete, select

from app.cli.__main__ import main as cli_main
from app.core.config import Settings
from app.core.logging import JsonLogFormatter
from app.db.engine import create_db_engine
from app.db.session import create_session_factory, transactional_session
from app.main import create_app
from app.modules.identity.csrf import CSRF_HEADER_NAME
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import AuditEvent, AuthSession, UserAccount, UserInvitation
from app.modules.identity.permissions import PermissionChange, ProjectPole, RolePermission
from app.modules.lacoste.models import OperationalRecord
from app.modules.lacoste.pilot import MarkEvent
from app.modules.lacoste.routing_config import OperationPole, Routing, RoutingSettings
from app.modules.identity.password import PasswordService
from app.modules.identity.rate_limit import LoginRateLimiter
from app.modules.identity.security import digest_opaque_token
from app.modules.identity.service import DuplicateUsernameError, create_user

POSTGRES_INTEGRATION_ENABLED = bool(os.getenv("POSTGRES_HOST"))

pytestmark = pytest.mark.skipif(
    not POSTGRES_INTEGRATION_ENABLED,
    reason="Testes de integração PostgreSQL requerem POSTGRES_HOST configurado.",
)


def _run_migrations_head() -> None:
    env = os.environ.copy()
    if env.get("POSTGRES_MIGRATE_USER") and env.get("POSTGRES_MIGRATE_PASSWORD"):
        env["POSTGRES_USER"] = env["POSTGRES_MIGRATE_USER"]
        env["POSTGRES_PASSWORD"] = env["POSTGRES_MIGRATE_PASSWORD"]
    result = subprocess.run(
        ["alembic", "upgrade", "head"],
        capture_output=True,
        text=True,
        check=False,
        timeout=90,
        env=env,
    )
    assert result.returncode == 0, f"alembic upgrade head falhou: {result.stderr}"


def _auth_test_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "app_env": "test",
        "app_debug": False,
        "postgres_host": os.environ["POSTGRES_HOST"],
        "postgres_port": int(os.environ.get("POSTGRES_PORT", "5432")),
        "postgres_db": os.environ["POSTGRES_DB"],
        "postgres_user": os.environ["POSTGRES_USER"],
        "postgres_password": os.environ["POSTGRES_PASSWORD"],
        # OWASP-compliant fast Argon2id parameters for deterministic CI runtime
        "auth_argon2_time_cost": 2,
        "auth_argon2_memory_cost": 19456,
        "auth_argon2_parallelism": 1,
        "auth_rate_limit_window_seconds": 60,
        "auth_rate_limit_account_attempts": 3,
        "auth_rate_limit_ip_attempts": 10,
    }
    defaults.update(overrides)
    return Settings(**defaults)


@pytest.fixture(scope="module")
def migrated_schema() -> None:
    """Ensure the disposable test PostgreSQL has revision 20261205_0002 applied."""
    _run_migrations_head()


@pytest.fixture()
def auth_settings(migrated_schema: None) -> Settings:
    return _auth_test_settings()


@pytest.fixture()
def auth_engine(auth_settings: Settings) -> Iterator[Engine]:
    engine = create_db_engine(auth_settings)
    assert engine is not None
    try:
        yield engine
    finally:
        # Clean test rows between test cases using least-privilege runtime role
        with engine.begin() as conn:
            conn.execute(delete(OperationPole))
            conn.execute(delete(MarkEvent))
            conn.execute(delete(PermissionChange))
            conn.execute(delete(AuditEvent))
            conn.execute(delete(AuthSession))
            conn.execute(delete(UserInvitation))
            conn.execute(delete(UserAccount).where(UserAccount.created_by.is_not(None)))
            conn.execute(delete(UserAccount))
        engine.dispose()


def _bootstrap_csrf(client: TestClient) -> str:
    resp = client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200
    assert resp.headers.get("cache-control") == "no-store"
    token = resp.json()["csrf_token"]
    assert len(token) >= 32
    assert client.cookies.get("famo_csrf") == token
    return token


def _seed_user(
    engine: Engine,
    settings: Settings,
    *,
    username: str = "operador.teste",
    display_name: str = "Operador Sintético",
    password: str = "frase-secreta-sintetica-famo-01",
    active: bool = True,
    is_superadmin: bool = False,
) -> UserAccount:
    factory = create_session_factory(engine)
    pwd_svc = PasswordService(settings)
    with transactional_session(factory) as db:
        return create_user(
            db,
            username=username,
            display_name=display_name,
            password=password,
            password_service=pwd_svc,
            active=active,
            is_superadmin=is_superadmin,
        )


def test_user_creation_normalization_and_duplicate_rejection(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Creating users must normalize username, hash with Argon2id, and reject duplicates."""
    factory = create_session_factory(auth_engine)
    pwd_svc = PasswordService(auth_settings)

    with transactional_session(factory) as db:
        created = create_user(
            db,
            username="  Joao.Silva_01 ",
            display_name="  João Silva  ",
            password=uuid4().hex,
            password_service=pwd_svc,
        )

    assert created.username == "joao.silva_01"
    assert created.display_name == "João Silva"
    assert created.active is True
    assert created.password_hash.startswith("$argon2id$")
    assert "passphrase-de-engenharia-famo-01" not in created.password_hash

    with pytest.raises(DuplicateUsernameError):
        with transactional_session(factory) as db:
            create_user(
                db,
                username="JOAO.SILVA_01",
                display_name="Outro Nome",
                password=uuid4().hex,
                password_service=pwd_svc,
            )


def test_login_me_protected_dependency_session_persistence_and_logout(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Full lifecycle: login -> HttpOnly cookie -> DB digest only -> /me -> reusable dep -> logout."""
    raw_password = uuid4().hex
    seeded = _seed_user(
        auth_engine,
        auth_settings,
        username="tecnico.gt",
        display_name="Técnico GT Sintético",
        password=raw_password,
    )

    app = create_app(auth_settings)

    # Register a test-only protected endpoint to verify reusable get_current_user dependency.
    @app.get("/api/v1/_test-protected")
    def _protected_probe(current_user: UserAccount = Depends(get_current_user)) -> dict[str, str]:
        return {"username": current_user.username, "user_id": str(current_user.id)}

    log_records: list[str] = []
    formatter = JsonLogFormatter(auth_settings)

    class _CaptureHandler(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            log_records.append(formatter.format(record))

    capture_handler = _CaptureHandler()
    auth_logger = logging.getLogger("app.auth")
    auth_logger.addHandler(capture_handler)

    try:
        with TestClient(app) as client:
            csrf_token = _bootstrap_csrf(client)

            # Login with uppercase/whitespace username to verify lookup normalization
            login_resp = client.post(
                "/api/v1/auth/login",
                json={"username": "  TECNICO.GT ", "password": raw_password},
                headers={
                    CSRF_HEADER_NAME: csrf_token,
                    "Origin": "http://127.0.0.1:5173",
                },
            )
            assert login_resp.status_code == 200
            assert login_resp.headers.get("cache-control") == "no-store"
            assert "access-control-allow-origin" not in {k.lower() for k in login_resp.headers}

            body = login_resp.json()
            assert body["user"]["id"] == str(seeded.id)
            assert body["user"]["username"] == "tecnico.gt"
            assert body["user"]["display_name"] == "Técnico GT Sintético"
            assert body["user"]["active"] is True
            assert body["user"]["last_login_at"] is not None
            assert "password_hash" not in login_resp.text
            assert "token_digest" not in login_resp.text
            assert raw_password not in login_resp.text

            # Verify HttpOnly, SameSite, and Path attributes on Set-Cookie header
            set_cookie_headers = login_resp.headers.get_list("set-cookie")
            session_cookie_header = next(
                h for h in set_cookie_headers if h.startswith("famo_session=")
            )
            assert "httponly" in session_cookie_header.lower()
            assert "samesite=lax" in session_cookie_header.lower()
            assert "path=/" in session_cookie_header.lower()

            raw_session_token = client.cookies.get("famo_session")
            assert raw_session_token is not None and len(raw_session_token) >= 40
            assert raw_session_token not in login_resp.text

            # Confirm CSRF token rotated on login
            rotated_csrf = client.cookies.get("famo_csrf")
            assert rotated_csrf is not None and rotated_csrf != csrf_token

            # Confirm DB stores ONLY SHA-256 digest, never raw token
            session_factory = create_session_factory(auth_engine)
            with session_factory() as db:
                db_session = db.execute(select(AuthSession)).scalar_one()
                assert db_session.user_id == seeded.id
                assert db_session.token_digest == digest_opaque_token(raw_session_token)
                assert db_session.token_digest != raw_session_token
                assert db_session.revoked_at is None
                first_session_id = db_session.id

            # GET /api/v1/auth/me succeeds with valid session cookie
            me_resp = client.get("/api/v1/auth/me")
            assert me_resp.status_code == 200
            assert me_resp.json()["user"]["username"] == "tecnico.gt"
            assert me_resp.json()["session"]["id"] == str(first_session_id)

            # Reusable dependency protects downstream routes
            protected_resp = client.get("/api/v1/_test-protected")
            assert protected_resp.status_code == 200
            assert protected_resp.json()["username"] == "tecnico.gt"

            # Re-login rotates session ID and revokes previous session (fixation protection)
            relogin_resp = client.post(
                "/api/v1/auth/login",
                json={"username": "tecnico.gt", "password": raw_password},
                headers={
                    CSRF_HEADER_NAME: rotated_csrf,
                    "Origin": "http://127.0.0.1:5173",
                },
            )
            assert relogin_resp.status_code == 200
            second_session_id = relogin_resp.json()["session"]["id"]
            assert second_session_id != str(first_session_id)
            with session_factory() as db:
                first_row = db.get(AuthSession, first_session_id)
                assert first_row is not None and first_row.revoked_at is not None

            # Logout revokes active session and clears cookie
            current_csrf = client.cookies.get("famo_csrf")
            assert current_csrf is not None
            logout_resp = client.post(
                "/api/v1/auth/logout",
                headers={
                    CSRF_HEADER_NAME: current_csrf,
                    "Origin": "http://127.0.0.1:5173",
                },
            )
            assert logout_resp.status_code == 200
            assert logout_resp.json() == {"status": "logged_out"}

            # Subsequent /me must be rejected with 401
            after_logout_me = client.get("/api/v1/auth/me")
            assert after_logout_me.status_code == 401
            assert after_logout_me.json()["error"]["code"] == "unauthorized"

            # Predictable idempotent logout when already logged out
            post_logout_csrf = client.cookies.get("famo_csrf")
            assert post_logout_csrf is not None
            second_logout = client.post(
                "/api/v1/auth/logout",
                headers={
                    CSRF_HEADER_NAME: post_logout_csrf,
                    "Origin": "http://127.0.0.1:5173",
                },
            )
            assert second_logout.status_code == 200
            assert second_logout.json() == {"status": "logged_out"}

        # Ensure structured logs recorded events and NEVER leaked passwords, hashes, or tokens
        all_logs = "\n".join(log_records)
        assert "auth.login.succeeded" in all_logs
        assert "auth.logout.succeeded" in all_logs
        assert raw_password not in all_logs
        assert seeded.password_hash not in all_logs
        assert raw_session_token not in all_logs
        assert digest_opaque_token(raw_session_token) not in all_logs
    finally:
        auth_logger.removeHandler(capture_handler)


def test_secure_cookie_attribute_set_in_staging_and_production(
    auth_engine: Engine,
) -> None:
    """Staging/production must emit Secure attribute on both session and CSRF cookies."""
    prod_settings = _auth_test_settings(
        app_env="production",
        auth_cookie_secure=True,
        auth_trusted_origins="https://famo.internal",
    )
    raw_password = uuid4().hex
    _seed_user(auth_engine, prod_settings, username="admin.prod", password=raw_password)

    app = create_app(prod_settings)
    with TestClient(app, base_url="https://famo.internal") as client:
        csrf_resp = client.get("/api/v1/auth/csrf")
        assert csrf_resp.status_code == 200
        csrf_cookie_header = csrf_resp.headers.get("set-cookie", "")
        assert "secure" in csrf_cookie_header.lower()
        csrf_token = csrf_resp.json()["csrf_token"]

        login_resp = client.post(
            "/api/v1/auth/login",
            json={"username": "admin.prod", "password": raw_password},
            headers={CSRF_HEADER_NAME: csrf_token, "Origin": "https://famo.internal"},
        )
        assert login_resp.status_code == 200
        session_cookie_header = next(
            h for h in login_resp.headers.get_list("set-cookie") if h.startswith("famo_session=")
        )
        assert "secure" in session_cookie_header.lower()
        assert "httponly" in session_cookie_header.lower()


def test_invalid_nonexistent_and_inactive_login_return_identical_generic_401(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Wrong password, unknown user, and inactive user must return identical generic 401 errors."""
    _seed_user(
        auth_engine,
        auth_settings,
        username="ativo.teste",
        password="password-correta-ativa-01",
        active=True,
    )
    _seed_user(
        auth_engine,
        auth_settings,
        username="inativo.teste",
        password="password-correta-inativa-01",
        active=False,
    )

    app = create_app(auth_settings)
    with TestClient(app) as client:
        csrf_token = _bootstrap_csrf(client)
        headers = {CSRF_HEADER_NAME: csrf_token, "Origin": "http://127.0.0.1:5173"}

        r_wrong_pw = client.post(
            "/api/v1/auth/login",
            json={"username": "ativo.teste", "password": "password-errada-123456"},
            headers=headers,
        )
        r_unknown = client.post(
            "/api/v1/auth/login",
            json={"username": "nao.existe", "password": "password-errada-123456"},
            headers=headers,
        )
        r_inactive = client.post(
            "/api/v1/auth/login",
            json={"username": "inativo.teste", "password": "password-correta-inativa-01"},
            headers=headers,
        )

        for resp in (r_wrong_pw, r_unknown, r_inactive):
            assert resp.status_code == 401
            err = resp.json()["error"]
            assert err["code"] == "invalid_credentials"
            assert err["message"] == "Credenciais inválidas."
            assert "famo_session" not in resp.cookies


def test_session_rejection_for_missing_expired_idle_revoked_and_deactivated_user(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """GET /auth/me must reject missing, unknown, expired, idle-expired, revoked, and deactivated accounts."""
    raw_password = uuid4().hex
    seeded = _seed_user(
        auth_engine,
        auth_settings,
        username="sessao.teste",
        password=raw_password,
    )
    app = create_app(auth_settings)
    session_factory = create_session_factory(auth_engine)

    with TestClient(app) as client:
        # 1. Missing session cookie
        assert client.get("/api/v1/auth/me").status_code == 401

        # 2. Unknown bogus cookie
        client.cookies.set("famo_session", "x" * 44)
        assert client.get("/api/v1/auth/me").status_code == 401
        client.cookies.clear()

        # Login cleanly
        csrf = _bootstrap_csrf(client)
        login_resp = client.post(
            "/api/v1/auth/login",
            json={"username": "sessao.teste", "password": raw_password},
            headers={CSRF_HEADER_NAME: csrf, "Origin": "http://127.0.0.1:5173"},
        )
        assert login_resp.status_code == 200
        session_id = login_resp.json()["session"]["id"]

        # 3. Idle timeout expiration
        with transactional_session(session_factory) as db:
            row = db.get(AuthSession, session_id)
            assert row is not None
            row.last_seen_at = datetime.now(UTC) - timedelta(
                minutes=auth_settings.session_idle_timeout_minutes + 5
            )
        assert client.get("/api/v1/auth/me").status_code == 401

        # Restore last_seen_at -> valid again
        with transactional_session(session_factory) as db:
            row = db.get(AuthSession, session_id)
            assert row is not None
            row.last_seen_at = datetime.now(UTC)
        assert client.get("/api/v1/auth/me").status_code == 200

        # 4. Absolute expiration
        with transactional_session(session_factory) as db:
            row = db.get(AuthSession, session_id)
            assert row is not None
            row.created_at = datetime.now(UTC) - timedelta(hours=10)
            row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
        assert client.get("/api/v1/auth/me").status_code == 401

        # Restore expires_at -> valid again
        with transactional_session(session_factory) as db:
            row = db.get(AuthSession, session_id)
            assert row is not None
            row.expires_at = datetime.now(UTC) + timedelta(hours=4)
        assert client.get("/api/v1/auth/me").status_code == 200

        # 5. User deactivation invalidates active session immediately
        with transactional_session(session_factory) as db:
            user_row = db.get(UserAccount, seeded.id)
            assert user_row is not None
            user_row.active = False
        assert client.get("/api/v1/auth/me").status_code == 401

        # Reactivate user, then test explicit revocation
        with transactional_session(session_factory) as db:
            user_row = db.get(UserAccount, seeded.id)
            assert user_row is not None
            user_row.active = True
            row = db.get(AuthSession, session_id)
            assert row is not None
            row.revoked_at = datetime.now(UTC)
        assert client.get("/api/v1/auth/me").status_code == 401


def test_csrf_protection_enforced_on_login_and_logout(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Missing/mismatched CSRF tokens and untrusted Origin/Referer must fail with 403 csrf_failed."""
    raw_password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="csrf.teste", password=raw_password)
    app = create_app(auth_settings)

    with TestClient(app) as client:
        # Missing CSRF completely
        r_no_csrf = client.post(
            "/api/v1/auth/login",
            json={"username": "csrf.teste", "password": raw_password},
        )
        assert r_no_csrf.status_code == 403
        assert r_no_csrf.json()["error"]["code"] == "csrf_failed"

        csrf = _bootstrap_csrf(client)

        # Mismatched header vs cookie
        r_bad_token = client.post(
            "/api/v1/auth/login",
            json={"username": "csrf.teste", "password": raw_password},
            headers={CSRF_HEADER_NAME: "wrong-token-" + ("z" * 32)},
        )
        assert r_bad_token.status_code == 403
        assert r_bad_token.json()["error"]["code"] == "csrf_failed"

        # Untrusted Origin even with valid CSRF token
        r_bad_origin = client.post(
            "/api/v1/auth/login",
            json={"username": "csrf.teste", "password": raw_password},
            headers={
                CSRF_HEADER_NAME: csrf,
                "Origin": "https://attacker.example",
            },
        )
        assert r_bad_origin.status_code == 403
        assert r_bad_origin.json()["error"]["code"] == "csrf_failed"

        # Untrusted Referer (without Origin) even with valid CSRF token
        r_bad_referer = client.post(
            "/api/v1/auth/login",
            json={"username": "csrf.teste", "password": raw_password},
            headers={
                CSRF_HEADER_NAME: csrf,
                "Referer": "https://attacker.example/login",
            },
        )
        assert r_bad_referer.status_code == 403
        assert r_bad_referer.json()["error"]["code"] == "csrf_failed"

        # Valid login succeeds
        r_ok = client.post(
            "/api/v1/auth/login",
            json={"username": "csrf.teste", "password": raw_password},
            headers={CSRF_HEADER_NAME: csrf, "Origin": "http://127.0.0.1:5173"},
        )
        assert r_ok.status_code == 200

        # Logout without CSRF header must fail 403 and NOT revoke active session
        r_logout_no_csrf = client.post("/api/v1/auth/logout")
        assert r_logout_no_csrf.status_code == 403
        assert r_logout_no_csrf.json()["error"]["code"] == "csrf_failed"
        assert client.get("/api/v1/auth/me").status_code == 200


def test_login_rate_limiting_and_recovery_via_http(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Repeated failed logins must trigger HTTP 429 with Retry-After and recover after window."""
    raw_password = "palavra-passe-ratelimit-valida-01"
    _seed_user(auth_engine, auth_settings, username="rate.teste", password=raw_password)

    now = 5000.0
    app = create_app(auth_settings)
    app.state.login_rate_limiter = LoginRateLimiter(
        window_seconds=60,
        max_account_attempts=3,
        max_ip_attempts=10,
        clock=lambda: now,
    )

    with TestClient(app) as client:
        csrf = _bootstrap_csrf(client)
        headers = {CSRF_HEADER_NAME: csrf, "Origin": "http://127.0.0.1:5173"}

        for _ in range(3):
            r = client.post(
                "/api/v1/auth/login",
                json={"username": "rate.teste", "password": "password-errada-123456"},
                headers=headers,
            )
            assert r.status_code == 401

        r_limited = client.post(
            "/api/v1/auth/login",
            json={"username": "rate.teste", "password": raw_password},
            headers=headers,
        )
        assert r_limited.status_code == 429
        assert r_limited.json()["error"]["code"] == "rate_limit_exceeded"
        assert int(r_limited.headers["retry-after"]) >= 1

        # Advance fake monotonic clock past window -> recovery allows valid login
        now += 61.0
        r_recovered = client.post(
            "/api/v1/auth/login",
            json={"username": "rate.teste", "password": raw_password},
            headers=headers,
        )
        assert r_recovered.status_code == 200
        assert r_recovered.json()["user"]["username"] == "rate.teste"


def test_transparent_argon2id_rehash_on_login(
    auth_engine: Engine,
    auth_settings: Settings,
) -> None:
    """Logging in with an older Argon2id parameter hash must transparently upgrade stored hash."""
    raw_password = "palavra-passe-rehash-sintetica-01"
    seeded = _seed_user(
        auth_engine,
        auth_settings,
        username="rehash.teste",
        password=raw_password,
    )
    old_hash = seeded.password_hash

    upgraded_settings = _auth_test_settings(
        auth_argon2_time_cost=3,
        auth_argon2_memory_cost=19456,
        auth_argon2_parallelism=1,
    )
    app = create_app(upgraded_settings)
    with TestClient(app) as client:
        csrf = _bootstrap_csrf(client)
        resp = client.post(
            "/api/v1/auth/login",
            json={"username": "rehash.teste", "password": raw_password},
            headers={CSRF_HEADER_NAME: csrf, "Origin": "http://127.0.0.1:5173"},
        )
        assert resp.status_code == 200

    factory = create_session_factory(auth_engine)
    with factory() as db:
        refreshed = db.get(UserAccount, seeded.id)
        assert refreshed is not None
        assert refreshed.password_hash != old_hash
        assert "t=3," in refreshed.password_hash


def test_cli_create_user_reads_stdin_validates_policy_rejects_duplicates_and_hides_secrets(
    auth_engine: Engine,
    auth_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Local CLI must create users transactionally, reject duplicates/weak passwords, and hide secrets."""
    secret_pw = f"cli-passphrase-sintetica-{uuid4().hex[:8]}"
    monkeypatch.setattr("sys.stdin", io.StringIO(f"{secret_pw}\n"))

    rc = cli_main(
        [
            "create-user",
            "--username",
            "CLI.Admin_01",
            "--display-name",
            "Administrador CLI",
            "--password-stdin",
        ],
        settings=auth_settings,
    )
    captured = capsys.readouterr()
    assert rc == 0
    assert "username=cli.admin_01" in captured.out
    assert secret_pw not in captured.out
    assert secret_pw not in captured.err
    assert "$argon2id$" not in captured.out
    assert "$argon2id$" not in captured.err

    # Duplicate username must fail with exit code 1
    monkeypatch.setattr("sys.stdin", io.StringIO(f"{secret_pw}\n"))
    rc_dup = cli_main(
        [
            "create-user",
            "--username",
            "cli.admin_01",
            "--display-name",
            "Duplicado",
            "--password-stdin",
        ],
        settings=auth_settings,
    )
    dup_out = capsys.readouterr()
    assert rc_dup == 1
    assert "já se encontra registado" in dup_out.err
    assert secret_pw not in dup_out.err

    # Weak password must fail with exit code 1
    monkeypatch.setattr("sys.stdin", io.StringIO("curta\n"))
    rc_weak = cli_main(
        [
            "create-user",
            "--username",
            "cli.weak_01",
            "--display-name",
            "Utilizador Fraco",
            "--password-stdin",
        ],
        settings=auth_settings,
    )
    weak_out = capsys.readouterr()
    assert rc_weak == 1
    assert "pelo menos 12" in weak_out.err


def test_catalogue_permissions_and_persistent_document(
    auth_engine: Engine, auth_settings: Settings, tmp_path
) -> None:
    from app.modules.catalog.fixture import fixture_id, seed_catalogue

    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    seed_catalogue(settings)
    seed_catalogue(settings)
    passwords = {role: uuid4().hex for role in ("reader", "superadmin")}
    with transactional_session(create_session_factory(auth_engine)) as db:
        for role, password in passwords.items():
            create_user(
                db, username=role, display_name=role, password=password,
                password_service=PasswordService(settings), is_superadmin=role == "superadmin",
            )

    article_url = f"/api/v1/articles/{fixture_id('article')}"
    document_url = f"{article_url}/documents/{fixture_id('lateral')}"
    admin_url = "/api/v1/admin/users"

    with TestClient(create_app(settings)) as client:
        for path in ("/api/v1/articles", article_url, document_url, admin_url):
            assert client.get(path).status_code == 401

        def sign_in(role: str) -> None:
            token = _bootstrap_csrf(client)
            result = client.post(
                "/api/v1/auth/login",
                json={"username": role, "password": passwords[role]},
                headers={"Origin": str(client.base_url), CSRF_HEADER_NAME: token},
            )
            assert result.status_code == 200

        sign_in("reader")
        assert client.get(admin_url).status_code == 403
        assert client.get("/api/v1/articles").json() == []
        assert client.get(article_url).status_code == 403
        assert client.get(document_url).status_code == 403

        sign_in("superadmin")
        cards = client.get("/api/v1/articles").json()
        assert len(cards) == 1
        assert cards[0]["component_count"] == 2
        article = client.get(article_url).json()
        component = next(row for row in article["components"] if row["code"] == "LAT-01")
        drawing = next(doc for doc in article["documents"] if doc["id"] == str(fixture_id("lateral")))
        assert component["quantity"] == 2
        assert component["material"]["name"] == "Melamina 19 mm"
        assert component["id"] == drawing["component_id"]
        response = client.get(document_url)
        assert response.headers["content-type"] == "application/pdf"
        assert response.headers["cache-control"] == "private, no-store"
        assert response.content.startswith(b"%PDF-")
        wrong_article = f"/api/v1/articles/{uuid4()}/documents/{drawing['id']}"
        assert client.get(wrong_article).status_code == 404

        result = client.get(admin_url)
        assert result.status_code == 200
        assert {account["username"] for account in result.json()} == {"reader", "superadmin"}
        assert "password_hash" not in result.json()[0]

        cookie = client.cookies.get(settings.session_cookie_name)
        token = _bootstrap_csrf(client)
        result = client.post(
            "/api/v1/auth/logout",
            headers={"Origin": str(client.base_url), CSRF_HEADER_NAME: token},
        )
        assert result.status_code == 200
        client.cookies.set(settings.session_cookie_name, cookie)
        assert client.get(document_url).status_code == 401


def test_catalogue_article_writes_preserve_shared_drawings(
    auth_engine: Engine, auth_settings: Settings, tmp_path
) -> None:
    from app.modules.catalog.fixture import fixture_id, seed_catalogue

    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    seed_catalogue(settings)
    source_id = fixture_id("article")
    api = "/api/v1/articles"
    source_path = f"{api}/{source_id}"
    document_path = f"{source_path}/documents/{fixture_id('lateral')}"
    fields = {
        "reference": "FAM016B-A",
        "name": "Artigo sintético",
        "category": "Ensaios",
        "dimensions": "100 × 200 × 300",
        "description": "Notas da amostra",
    }
    password = uuid4().hex
    with transactional_session(create_session_factory(auth_engine)) as db:
        for role in ("reader", "superadmin"):
            create_user(
                db, username=role, display_name=role, password=password,
                password_service=PasswordService(settings), is_superadmin=role == "superadmin",
            )

    with TestClient(create_app(settings)) as client:
        origin = {"Origin": str(client.base_url)}

        def csrf_headers() -> dict[str, str]:
            return {**origin, CSRF_HEADER_NAME: _bootstrap_csrf(client)}

        def sign_in(role: str) -> dict[str, str]:
            login = client.post(
                "/api/v1/auth/login",
                json={"username": role, "password": password},
                headers=csrf_headers(),
            )
            assert login.status_code == 200
            assert login.json()["can_write_articles"] == (role == "superadmin")
            return csrf_headers()

        assert client.post(api, json=fields).status_code == 401
        reader = sign_in("reader")
        assert client.get(source_path).status_code == 403
        assert client.get(document_path).status_code == 403
        assert client.post(api, json=fields, headers=reader).status_code == 403
        assert client.put(source_path, json=fields, headers=reader).status_code == 403
        assert client.post(f"{source_path}/duplicate", json=fields, headers=reader).status_code == 403
        assert client.delete(source_path, headers=reader).status_code == 403

        admin = sign_in("superadmin")
        assert client.post(api, json=fields, headers=origin).status_code == 403
        created = client.post(api, json=fields, headers=admin)
        assert created.status_code == 201
        created_path = f"{api}/{created.json()['id']}"
        assert created.json()["components"] == []
        assert created.json()["documents"] == []
        assert created.json()["list_date"] is None
        assert client.post(api, json=fields, headers=admin).status_code == 409
        assert client.get(f"{api}/categories").json().count("Ensaios") == 1

        edited_fields = {**fields, "name": "Artigo editado", "reference": "FAM016B-EDIT"}
        assert client.put(created_path, json=edited_fields, headers=admin).status_code == 200
        assert client.get(created_path).json()["name"] == edited_fields["name"]
        assert client.get(created_path).json()["reference"] == edited_fields["reference"]
        assert client.delete(created_path, headers=admin).status_code == 204

        source = client.get(source_path).json()
        copy_fields = {
            **{name: source[name] for name in fields},
            "reference": source["reference"] + "-B",
            "name": "Cópia sintética",
        }
        copied = client.post(f"{source_path}/duplicate", json=copy_fields, headers=admin)
        assert copied.status_code == 201
        clone = copied.json()
        assert clone["id"] != source["id"]
        assert client.post(f"{source_path}/duplicate", json=copy_fields, headers=admin).status_code == 409
        clone_path = f"{api}/{clone['id']}"
        assert client.get(clone_path).json() == clone
        for field in ("components", "documents", "furniture_quantity", "revision", "assembly_steps", "list_date"):
            assert clone[field] == source[field]

        copy_pdf = f"{clone_path}/documents/{fixture_id('lateral')}"
        original_pdf = client.get(document_path).content
        assert client.get(copy_pdf, headers={"Range": "bytes=0-4"}).content == b"%PDF-"
        assert client.get(copy_pdf).content == original_pdf
        assert client.delete(clone_path, headers=admin).status_code == 204
        assert client.get(clone_path).status_code == 404
        assert client.get(copy_pdf).status_code == 404
        assert client.get(source_path).json() == source
        assert client.get(document_path).content == original_pdf
        assert (tmp_path / str(fixture_id("lateral"))).is_file()
        assert client.delete(source_path, headers=admin).status_code == 204
        assert list(tmp_path.iterdir()) == []


def test_drawing_upload_association_order_permissions_and_shared_removal(
    auth_engine: Engine, auth_settings: Settings, tmp_path, monkeypatch
) -> None:
    from urllib.parse import quote

    from app.modules.catalog import drawings
    from app.modules.catalog.fixture import fixture_id, seed_catalogue, synthetic_pdf, synthetic_thumbnail
    from app.modules.catalog.models import Blob
    from app.modules.catalog.storage import MAX_DRAWING_BYTES

    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    seed_catalogue(settings)
    source_id = fixture_id("article")
    article_url = f"/api/v1/articles/{source_id}"
    documents_url = f"{article_url}/documents"
    fixture_pdf = f"{documents_url}/{fixture_id('general')}"
    file_data = synthetic_pdf("Desenho de ensaio", 200, 320)
    image = synthetic_thumbnail()
    password = uuid4().hex

    with transactional_session(create_session_factory(auth_engine)) as db:
        for role in ("reader", "superadmin"):
            create_user(
                db, username=role, display_name=role, password=password,
                password_service=PasswordService(settings), is_superadmin=role == "superadmin",
            )

    with TestClient(create_app(settings)) as client:
        origin = {"Origin": str(client.base_url)}

        def csrf_headers() -> dict[str, str]:
            return {**origin, CSRF_HEADER_NAME: _bootstrap_csrf(client)}

        def sign_in(role: str) -> dict[str, str]:
            login = client.post(
                "/api/v1/auth/login",
                json={"username": role, "password": password},
                headers=csrf_headers(),
            )
            assert login.status_code == 200
            return csrf_headers()

        def upload(filename: str, data: bytes, kind: str = "general"):
            return client.post(
                documents_url, params={"kind": kind}, content=data,
                headers={**admin, "X-File-Name": quote(filename)},
            )

        assert client.get(fixture_pdf).status_code == 401
        reader = sign_in("reader")
        assert client.get(fixture_pdf).status_code == 403
        assert client.post(
            documents_url, params={"kind": "general"}, content=file_data,
            headers={**reader, "X-File-Name": "Ensaio.pdf"},
        ).status_code == 403
        assert client.patch(fixture_pdf, json={"name": "Teste"}, headers=reader).status_code == 403
        assert client.post(f"{fixture_pdf}/move-forward", headers=reader).status_code == 403
        assert client.delete(fixture_pdf, headers=reader).status_code == 403

        admin = sign_in("superadmin")
        assert client.post(
            documents_url, params={"kind": "general"}, content=file_data,
            headers={**origin, "X-File-Name": "example.pdf"},
        ).status_code == 403
        assert upload("disfarce.pdf", b"<svg></svg>").status_code == 415
        assert upload("grande.pdf", b"x" * (MAX_DRAWING_BYTES + 1)).status_code == 413
        original = client.get(article_url).json()["documents"]

        def full_volume(*_args):
            raise OSError("synthetic filesystem error")

        with monkeypatch.context() as patch:
            patch.setattr(drawings, "write_asset", full_volume)
            assert upload("sem-espaço.pdf", file_data).status_code == 507
        assert client.get(article_url).json()["documents"] == original

        response = upload("Vista de ensaio.pdf", file_data)
        assert response.status_code == 201
        file = next(item for item in response.json()["documents"] if item["name"] == "Vista de ensaio")
        assert file["name"] == "Vista de ensaio"
        assert file["media_type"] == "application/pdf"
        pdf_url = f"{documents_url}/{file['id']}"
        assert client.get(pdf_url).content == file_data
        assert "Vista%20de%20ensaio.pdf" in client.get(pdf_url).headers["content-disposition"]

        attached = upload("03.4 lat_01.png", image, "component")
        assert attached.status_code == 201
        drawing = attached.json()["documents"][-1]
        assert drawing["component_id"] == str(fixture_id("LAT-01"))
        image_url = f"{documents_url}/{drawing['id']}"
        renamed = client.patch(image_url, json={"name": "BAS-01"}, headers=admin)
        assert renamed.status_code == 200
        assert renamed.json()["documents"][-1]["component_id"] == str(fixture_id("BAS-01"))
        unmatched = upload("sem-associação.png", image, "component")
        assert unmatched.status_code == 201
        free_image = unmatched.json()["documents"][-1]
        assert free_image["component_id"] is None
        assert client.get(f"{documents_url}/{free_image['id']}").content == image

        moved = client.post(f"{pdf_url}/move-forward", headers=admin)
        assert moved.status_code == 200
        persisted = client.get(article_url).json()["documents"]
        generals = [item["id"] for item in persisted if item["kind"] != "component"]
        assert generals == [
            str(fixture_id("thumb")), str(fixture_id("general")), file["id"], str(fixture_id("assembly"))
        ]
        for _ in range(2):
            assert client.post(f"{pdf_url}/move-forward", headers=admin).status_code == 200
        assert client.get("/api/v1/articles").json()[0]["thumbnail"]["id"] == file["id"]

        for filename, contents, media_type in (
            ("ensaio.jpg", b"\xff\xd8synthetic", "image/jpeg"),
            ("ensaio.gif", b"GIF89asynthetic", "image/gif"),
            ("ensaio.webp", b"RIFF\x00\x00\x00\x00WEBPsynthetic", "image/webp"),
        ):
            typed = upload(filename, contents)
            assert typed.status_code == 201
            title = filename.rsplit(".", 1)[0]
            typed_doc = next(item for item in typed.json()["documents"] if item["name"] == title)
            typed_url = f"{documents_url}/{typed_doc['id']}"
            assert client.get(typed_url).headers["content-type"] == media_type
            assert client.delete(typed_url, headers=admin).status_code == 200

        clone = client.post(
            f"{article_url}/duplicate", json={"reference": "FAM016C-B", "name": "Cópia sintética"}, headers=admin,
        )
        assert clone.status_code == 201
        clone_url = f"/api/v1/articles/{clone.json()['id']}"
        shared_pdf = f"{clone_url}/documents/{file['id']}"
        assert client.get(shared_pdf).content == file_data
        clone_image = f"{clone_url}/documents/{drawing['id']}"
        assert client.patch(clone_image, json={"name": "LAT-01"}, headers=admin).status_code == 200
        assert next(d for d in client.get(article_url).json()["documents"] if d["id"] == drawing["id"])["name"] == "BAS-01"
        assert client.delete(shared_pdf, headers=admin).status_code == 200
        assert client.get(shared_pdf).status_code == 404
        assert client.get(pdf_url).content == file_data

        assert client.delete(clone_url, headers=admin).status_code == 204
        for url in (pdf_url, image_url, f"{documents_url}/{free_image['id']}"):
            assert client.delete(url, headers=admin).status_code == 200
            assert client.get(url).status_code == 404
        assert client.get(article_url).json()["documents"] == original
        assert client.get(fixture_pdf).content.startswith(b"%PDF-")
        assert len(list(tmp_path.iterdir())) == len(original)

    with auth_engine.connect() as conn:
        assert set(conn.scalars(select(Blob.id))) == {fixture_id(key) for key in ("thumb", "general", "assembly", "lateral", "base")}


def test_lacoste_operational_import_preserves_ids_assets_and_removed_article_rows(
    auth_engine: Engine, auth_settings: Settings, tmp_path
) -> None:
    from hashlib import sha256

    from app.modules.catalog.fixture import synthetic_pdf
    from app.modules.catalog.models import LegacyArticleSnapshot

    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    base = "/api/v1/lacoste"
    article, shop, item, asset = "LAC-ART-TESTE", "LAC-LOJA-TESTE", "linha-teste", "desenho-de-teste"
    pdf = synthetic_pdf("Desenho sintetico", 200, 320)
    password = uuid4().hex
    with transactional_session(create_session_factory(auth_engine)) as db:
        for role in ("reader", "superadmin"):
            create_user(
                db, username=role, display_name=role, password=password,
                password_service=PasswordService(settings), is_superadmin=role == "superadmin",
            )

    cut_row = {
        "uid": "PECA-LOCAL-01", "peca": "LATERAL-1", "qtd": "2,5", "cf": "300,5", "lf": 100,
        "ef": 19, "cc": 302, "lc": 101, "ec": 19, "placa": "Melamina 19 mm",
        "grupo": "Melamina", "processo": ["corte", "orlagem"], "modulo": "BIESSE", "programa": "PECA01",
    }
    source = {
        "ref": "FAM016D-01", "nome": "Bancada sintética", "dimensoes": "100 × 200 × 300",
        "qtdMoveis": 2, "codigos": [cut_row], "desenhosGerais": [{"id": asset, "nome": "Desenho geral", "tipo": "pdf"}],
        "componentes": [{"id": "componente-em-falta", "nome": "LATERAL-1", "tipo": "pdf"}],
    }
    records = [
        {"collection": "artigos", "id": article, "data": source},
        {"collection": "lojas", "id": shop, "data": {
            "nome": "Loja sintética", "estado": "Em produção", "itens": [{"uid": item, "artigoId": article, "qtd": 3}],
        }},
        {"collection": "picagens", "id": f"{shop}~{item}~corte", "data": {
            "lojaId": shop, "itemUid": item, "artigoId": article, "setor": "corte", "comps": {"PECA-LOCAL-01": {"qtd": 2}},
        }},
        {"collection": "envios", "id": "envio-teste", "data": {
            "lojaId": shop, "itemUid": item, "artigoId": article, "qtd": 1, "tipo": "artigo",
        }},
    ]
    with TestClient(create_app(settings)) as client:
        origin = {"Origin": str(client.base_url)}

        def csrf_headers() -> dict:
            return {**origin, CSRF_HEADER_NAME: _bootstrap_csrf(client)}

        def sign_in(role: str) -> dict:
            result = client.post(
                "/api/v1/auth/login",
                json={"username": role, "password": password}, headers=csrf_headers(),
            )
            assert result.status_code == 200
            return csrf_headers()

        assert client.get(base + "/snapshot").status_code == 401
        admin = sign_in("superadmin")
        assert client.put(base + "/assets/" + asset, content=pdf, headers={
            **admin, "X-File-Name": "sintetico.pdf",
        }).status_code == 200
        loaded = client.post(base + "/import/docs", json={"records": records}, headers=admin)
        assert loaded.status_code == 200
        assert loaded.json() == {"written": 4, "skipped": 0}
        snapshot = client.get(base + "/snapshot")
        assert client.get(base + "/snapshot", headers={"If-None-Match": snapshot.headers["ETag"]}).status_code == 304
        payload = snapshot.json()["collections"]
        legacy_id = None
        for record in records:
            saved = next(row for row in payload[record["collection"]] if row["id"] == record["id"])["data"]
            if record["collection"] == "lojas":
                row = saved["itens"][0]
                legacy_id = row.pop("legacySnapshotId")
                legacy = snapshot.json()["revision_articles"][legacy_id]
                assert legacy["codigos"] == [cut_row]
            assert saved == record["data"] or record["collection"] == "artigos"
        assert legacy_id is not None
        article_snapshot = next(row["data"] for row in payload["artigos"] if row["id"] == article)
        assert article_snapshot["codigos"] == [cut_row]
        assert article_snapshot["componentes"] == source["componentes"]
        catalogue_record = next(row for row in client.get("/api/v1/articles").json() if row["reference"] == source["ref"])
        assert catalogue_record["component_count"] == 1
        assert sha256(client.get(base + "/assets/" + asset).content).digest() == sha256(pdf).digest()
        assert client.get(base + "/assets/componente-em-falta").status_code == 404

        again = client.post(base + "/import/docs", json={"records": records}, headers=admin)
        assert again.json() == {"written": 0, "skipped": 4}
        assert client.get(base + "/snapshot").json() == snapshot.json()
        recovered = synthetic_pdf("Desenho recuperado", 200, 320)
        missing_path = "/assets/componente-em-falta"
        assert client.put(base + missing_path, content=recovered, headers=admin).status_code == 409
        assert client.put(base + "/backup" + missing_path, content=recovered, headers=admin).status_code == 200
        assert client.get(base + missing_path).content == recovered
        assert client.put(base + "/backup" + missing_path, content=pdf, headers=admin).status_code == 409

        duplicate = {**source, "ref": "FAM016D-02", "nome": "Cópia sintética"}
        assert client.put(base + "/docs/artigos/copia-local", json=duplicate, headers=admin).status_code == 204
        assert client.delete(base + "/docs/artigos/" + article, headers=admin).status_code == 204
        assert client.get(base + "/snapshot").json()["collections"]["lojas"][0]["data"]["itens"][0]["artigoId"] == article
        assert client.get(base + "/assets/" + asset).content == pdf

        reader = sign_in("reader")
        assert client.get(base + "/assets/" + asset).status_code == 403
        assert client.get(base + "/snapshot").status_code == 403
        assert client.get(base + "/backup/snapshot").status_code == 403
        assert client.delete(base + "/docs/lojas/" + shop, headers=reader).status_code == 403
        assert client.post(base + "/import/docs", json={"records": records}, headers=reader).status_code == 403
        admin = sign_in("superadmin")
        assert client.delete(base + "/docs/artigos/copia-local", headers=admin).status_code == 204
        # The article is gone, but the project still owns its technical evidence and drawing.
        assert client.get(base + "/assets/" + asset).content == pdf
        current = client.get(base + "/snapshot").json()
        assert all(row["id"] != article for row in current["collections"]["artigos"])
        assert current["revision_articles"][legacy_id]["codigos"] == [cut_row]
        for record in records[1:]:
            response = client.delete(base + "/docs/" + record["collection"] + "/" + record["id"], headers=admin)
            assert response.status_code == 204
        with transactional_session(create_session_factory(auth_engine)) as db:
            db.execute(delete(LegacyArticleSnapshot).where(LegacyArticleSnapshot.id == UUID(legacy_id)))


@pytest.fixture()
def invitation_mailbox(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    mailbox: list[EmailMessage] = []

    class CaptureSMTP:
        def __init__(self, host: str, port: int, timeout: int) -> None:
            assert (host, port) == ("mailpit", 1025)
            assert timeout > 0

        def send_message(self, message: EmailMessage) -> None:
            mailbox.append(message)
            if message["To"] == "falha@example.test":
                raise SMTPException("synthetic SMTP failure")

        def close(self) -> None:
            pass

    monkeypatch.setattr("app.modules.identity.invitation_mail.smtplib.SMTP", CaptureSMTP)
    return mailbox


def _invitation_headers(client: TestClient) -> dict[str, str]:
    return {CSRF_HEADER_NAME: _bootstrap_csrf(client), "Origin": "http://127.0.0.1:5173"}


def _invitation_login(client: TestClient, username: str, password: str):
    return client.post("/api/v1/auth/login", headers=_invitation_headers(client), json={
        "username": username, "password": password,
    })


def _invitation_token(message: EmailMessage) -> str:
    content = message.get_body(preferencelist=("plain",)).get_content()
    link = next(line for line in content.splitlines() if line.startswith("http"))
    base, token = link.split("/#convite=")
    assert base == "http://127.0.0.1:5173"
    return token


def _accepted_payload(token: str, username: str, password: str) -> dict:
    return {"token": token, "username": username, "display_name": "Conta convidada de teste",
            "password": password, "password_confirmation": password}


def test_direct_user_password_change_and_permissions(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage],
) -> None:
    root_password, admin_password, temporary, new_password = (uuid4().hex for _ in range(4))
    root = _seed_user(auth_engine, auth_settings, username="root.directo", password=root_password, is_superadmin=True)
    operational = _seed_user(auth_engine, auth_settings, username="admin.directo", password=admin_password)
    app = create_app(auth_settings.model_copy(update={"invite_mail_mode": "capture"}))
    root_client, admin_client, new_client = TestClient(app), TestClient(app), TestClient(app)
    assert _invitation_login(root_client, root.username, root_password).status_code == 200
    assert _invitation_login(admin_client, operational.username, admin_password).status_code == 200
    access = {"active": True, "assignments": [{"role": "admin", "project": "", "pole": "", "sector": ""}]}
    assert root_client.put(f"/api/v1/admin/users/{operational.id}/access",
                           headers=_invitation_headers(root_client), json=access).status_code == 200
    url = "/api/v1/admin/users"
    payload = {"email": "  Ensaio@Example.Test  ", "password": temporary}
    assert admin_client.post(url, headers=_invitation_headers(admin_client), json=payload).status_code == 403
    assert root_client.post(url, headers=_invitation_headers(root_client),
                            json={"email": "invalido", "password": temporary}).status_code == 422
    created = root_client.post(url, headers=_invitation_headers(root_client), json=payload)
    assert created.status_code == 201
    account = created.json()
    assert account["email"] == "ensaio@example.test"
    assert account["created_by"] == str(root.id) and account["created_at"]
    assert account["assignments"] == [{"role": "operator", "project": "", "pole": "", "sector": ""}]
    assert temporary not in created.text and "password_hash" not in created.text
    assert invitation_mailbox == []
    assert root_client.post(url, headers=_invitation_headers(root_client), json=payload).status_code == 409
    assert root_client.post("/api/v1/admin/invitations", headers=_invitation_headers(root_client),
                            json={"email": "ensaio@example.test"}).status_code == 409
    invite = root_client.post("/api/v1/admin/invitations", headers=_invitation_headers(root_client),
                              json={"email": "pendente@example.test"})
    assert invite.status_code == 201 and len(invitation_mailbox) == 1
    assert root_client.post(url, headers=_invitation_headers(root_client),
                            json={"email": "pendente@example.test", "password": temporary}).status_code == 409
    assert root_client.put(f"{url}/{account['id']}/access",
                           headers=_invitation_headers(root_client), json=access).status_code == 200

    login = _invitation_login(new_client, " ENSAIO@example.test ", temporary)
    assert login.status_code == 200 and login.json()["must_change_password"] is True
    old_token = new_client.cookies.get("famo_session")
    assert new_client.get("/api/v1/auth/me").json()["must_change_password"] is True
    for path in ("/api/v1/lacoste/snapshot", "/api/v1/articles",
                 "/api/v1/articles/00000000-0000-0000-0000-000000000001/documents/00000000-0000-0000-0000-000000000002",
                 "/api/v1/lacoste/assets/test.pdf", "/api/v1/admin/users"):
        assert new_client.get(path).status_code == 403
    assert _invitation_login(new_client, root.username, root_password).status_code == 403
    change = "/api/v1/auth/change-password"
    assert new_client.post(change, headers=_invitation_headers(new_client),
                           json={"password": temporary, "password_confirmation": temporary}).status_code == 422
    assert new_client.post(change, headers=_invitation_headers(new_client),
                           json={"password": new_password, "password_confirmation": "outra"}).status_code == 422
    result = new_client.post(change, headers=_invitation_headers(new_client),
                             json={"password": new_password, "password_confirmation": new_password})
    assert result.status_code == 200 and result.json()["must_change_password"] is False
    assert temporary not in result.text and new_password not in result.text
    assert new_client.cookies.get("famo_session") != old_token
    assert new_client.get("/api/v1/lacoste/snapshot").status_code == 200
    replay = TestClient(app)
    replay.cookies.set("famo_session", old_token)
    assert replay.get("/api/v1/auth/me").status_code == 401
    assert _invitation_login(replay, "ensaio@example.test", temporary).status_code == 401
    assert _invitation_login(replay, "ensaio@example.test", new_password).status_code == 200
    assert _invitation_login(TestClient(app), operational.username, admin_password).status_code == 200


def test_temporary_login_racing_password_change_is_revoked(
    auth_engine: Engine, auth_settings: Settings, monkeypatch: pytest.MonkeyPatch,
) -> None:
    root_password, temporary, new_password = (uuid4().hex for _ in range(3))
    _seed_user(auth_engine, auth_settings, username="root.race", password=root_password, is_superadmin=True)
    app = create_app(auth_settings)
    root, first, concurrent = TestClient(app), TestClient(app), TestClient(app)
    assert _invitation_login(root, "root.race", root_password).status_code == 200
    assert root.post("/api/v1/admin/users", headers=_invitation_headers(root),
                     json={"email": "race@example.test", "password": temporary}).status_code == 201
    assert _invitation_login(first, "race@example.test", temporary).status_code == 200
    headers = _invitation_headers(first)
    entered, release = Event(), Event()
    password_service = app.state.password_service
    original_verify = password_service.verify_password

    def blocked_verify(stored_hash: str, candidate: str) -> bool:
        if candidate == temporary:
            entered.set()
            assert release.wait(timeout=10)
        return original_verify(stored_hash, candidate)

    monkeypatch.setattr(password_service, "verify_password", blocked_verify)
    with ThreadPoolExecutor(max_workers=2) as pool:
        login = pool.submit(_invitation_login, concurrent, "race@example.test", temporary)
        assert entered.wait(timeout=10)
        change = pool.submit(first.post, "/api/v1/auth/change-password", headers=headers,
                             json={"password": new_password, "password_confirmation": new_password})
        try:
            with pytest.raises(FutureTimeoutError):
                change.result(timeout=0.5)
        finally:
            release.set()
        assert login.result(timeout=10).status_code == 200
        assert change.result(timeout=10).status_code == 200
    assert concurrent.get("/api/v1/auth/me").status_code == 401


def test_invitation_admin_delivery_and_normal_account(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage],
) -> None:
    admin_password, new_password = uuid4().hex, uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.convite", password=admin_password, is_superadmin=True)
    app = create_app(auth_settings.model_copy(update={"invite_mail_mode": "capture"}))
    admin = TestClient(app)
    invited = TestClient(app)
    base = "/api/v1/admin/invitations"
    accept = "/api/v1/auth/invitations/accept"
    assert invited.get(base).status_code == 401
    assert _invitation_login(admin, "admin.convite", admin_password).status_code == 200
    assert admin.post(base, json={"email": "novo@example.test"}).status_code == 403
    response = admin.post(base, headers=_invitation_headers(admin), json={"email": "Novo@Example.Test"})
    assert response.status_code == 201
    result = response.json()
    assert result["email"] == "novo@example.test" and result["delivery"] == "sent"
    token = _invitation_token(invitation_mailbox[0])
    assert token not in response.text and "token_digest" not in response.text
    with create_session_factory(auth_engine)() as db:
        record = db.scalar(select(UserInvitation))
        assert record.token_digest == digest_opaque_token(token)
        assert record.expires_at - record.issued_at == timedelta(hours=24)
    assert admin.post(base, headers=_invitation_headers(admin), json={"email": "novo@example.test"}).status_code == 409
    assert len(invitation_mailbox) == 1
    assert invited.get(accept).status_code == 405
    payload = _accepted_payload(token, "novo.convite", new_password)
    assert invited.post(accept, json=payload).status_code == 403
    headers = _invitation_headers(invited)
    assert invited.post(accept, headers=headers, json=payload | {"password_confirmation": "diferente"}).status_code == 422
    assert invited.post(accept, headers=headers, json=payload | {"password": "curta", "password_confirmation": "curta"}).status_code == 422
    assert invited.post(accept, headers=headers, json=payload | {"username": "admin.convite"}).status_code == 409
    assert invited.post(accept, headers=headers, json=payload).json() == {"username": "novo.convite"}
    assert invited.post(accept, headers=headers, json=payload).status_code == 410
    assert admin.get(base).json()[0]["status"] == "accepted"
    assert admin.delete(f"{base}/{result['id']}", headers=_invitation_headers(admin)).status_code == 409
    accepted = next(row for row in admin.get("/api/v1/admin/users").json() if row["username"] == "novo.convite")
    assert "convite" in accepted["deletion_blocked_reason"]
    assert admin.delete(f"/api/v1/admin/users/{accepted['id']}", headers=_invitation_headers(admin)).status_code == 409
    for action in ("revoke", "resend"):
        assert admin.post(f"{base}/{result['id']}/{action}", headers=_invitation_headers(admin)).status_code == 409
    assert _invitation_login(admin, "admin.convite", admin_password).json()["is_superadmin"] is True

    session = _invitation_login(invited, "novo.convite", new_password)
    assert session.status_code == 200
    assert session.json()["is_superadmin"] is False
    assert session.json()["access_pending"] is True
    listed = next(user for user in admin.get("/api/v1/admin/users").json() if user["username"] == "novo.convite")
    assert listed["assignments"] == [{"role": "operator", "project": "", "pole": "", "sector": ""}]
    assert invited.get("/api/v1/admin/users").status_code == 403
    assert invited.get(base).status_code == 403
    assert invited.post(base, headers=_invitation_headers(invited), json={"email": "outra@example.test"}).status_code == 403


def test_invitation_expiry_revoke_resend_and_smtp_failure(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage],
) -> None:
    password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.convite", password=password, is_superadmin=True)
    app = create_app(auth_settings.model_copy(update={"invite_mail_mode": "capture"}))
    admin, invited = TestClient(app), TestClient(app)
    assert _invitation_login(admin, "admin.convite", password).status_code == 200
    headers = _invitation_headers(admin)
    base = "/api/v1/admin/invitations"
    accept = "/api/v1/auth/invitations/accept"
    invited_headers = _invitation_headers(invited)
    issued = admin.post(base, headers=headers, json={"email": "rotacao@example.test"}).json()
    path = f"{base}/{issued['id']}"
    old_token = _invitation_token(invitation_mailbox[-1])
    with transactional_session(create_session_factory(auth_engine)) as db:
        db.scalar(select(UserInvitation)).expires_at = datetime.now(UTC) - timedelta(seconds=1)
    assert admin.get(base).json()[0]["status"] == "expired"
    assert invited.post(accept, headers=invited_headers, json=_accepted_payload(old_token, "novo.teste", password)).status_code == 410
    assert admin.post(path + "/resend", headers=headers).json()["status"] == "pending"
    resend_token = _invitation_token(invitation_mailbox[-1])
    assert resend_token != old_token
    assert invited.post(accept, headers=invited_headers, json=_accepted_payload(old_token, "novo.teste", password)).status_code == 410
    assert admin.post(path + "/revoke", headers=headers).json()["status"] == "revoked"
    assert invited.post(accept, headers=invited_headers, json=_accepted_payload(resend_token, "novo.teste", password)).status_code == 410

    failure = admin.post(base, headers=headers, json={"email": "falha@example.test"})
    assert failure.status_code == 201 and failure.json()["delivery"] == "failed"
    assert next(row for row in admin.get(base).json() if row["email"] == "falha@example.test")["delivery"] == "failed"
    assert _invitation_token(invitation_mailbox[-1]) not in failure.text


def test_invitation_has_one_winner_with_concurrent_acceptance(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage],
) -> None:
    password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.concorrencia", password=password, is_superadmin=True)
    app = create_app(auth_settings.model_copy(update={"invite_mail_mode": "capture"}))
    admin = TestClient(app)
    assert _invitation_login(admin, "admin.concorrencia", password).status_code == 200
    assert admin.post("/api/v1/admin/invitations", headers=_invitation_headers(admin),
                      json={"email": "concorrencia@example.test"}).status_code == 201
    token = _invitation_token(invitation_mailbox[0])
    start = Barrier(2)

    def accept(username: str) -> int:
        with TestClient(app) as client:
            headers = _invitation_headers(client)
            start.wait(timeout=10)
            return client.post("/api/v1/auth/invitations/accept", headers=headers,
                               json=_accepted_payload(token, username, password)).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(accept, ("concorrente.a", "concorrente.b"))) == [200, 410]
    with create_session_factory(auth_engine)() as db:
        assert len(list(db.scalars(select(UserAccount).where(UserAccount.username.like("concorrente.%"))))) == 1


def test_pilot_scopes_permissions_and_mark_regularization(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage], tmp_path,
) -> None:
    settings = auth_settings.model_copy(update={"invite_mail_mode": "capture", "document_storage_path": str(tmp_path)})
    admin_password, operator_password, manager_password = (uuid4().hex for _ in range(3))
    admin_user = _seed_user(auth_engine, settings, username="admin.piloto", password=admin_password, is_superadmin=True)
    manager_user = _seed_user(auth_engine, settings, username="responsavel.piloto", password=manager_password)
    app = create_app(settings)
    admin, operator, manager = (TestClient(app) for _ in range(3))
    api, admin_api = "/api/v1", "/api/v1/admin"
    work_url = api + "/pilot/work"
    assert _invitation_login(admin, "admin.piloto", admin_password).status_code == 200
    assert _invitation_login(manager, "responsavel.piloto", manager_password).status_code == 200
    assert admin.post(admin_api + "/invitations", headers=_invitation_headers(admin),
                      json={"email": "piloto@example.test"}).status_code == 201
    token = _invitation_token(invitation_mailbox[0])
    payload = _accepted_payload(token, "operador.piloto", operator_password)
    assert operator.post(api + "/auth/invitations/accept", headers=_invitation_headers(operator), json=payload).status_code == 200
    login = _invitation_login(operator, "operador.piloto", operator_password)
    assert login.status_code == 200 and login.json()["access_pending"] is True
    operator_id = login.json()["user"]["id"]
    assert operator.get(work_url).json() == {"projects": [], "awaiting_scope": True}

    def assign(user_id, scopes: list[dict], active: bool = True):
        return admin.put(f"{admin_api}/users/{user_id}/access", headers=_invitation_headers(admin),
                         json={"active": active, "assignments": scopes})

    def mark(client: TestClient, project: str, sector: str, action: str, components: list[str] | None = None,
             reason: str = "", version: str = ""):
        return client.post(f"{api}/pilot/projects/{project}/items/item-piloto/marks/{sector}",
                           headers=_invitation_headers(client),
                           json={"action": action, "components": components or [], "reason": reason, "version": version})

    assert assign(admin_user.id, [], active=False).status_code == 409
    assert assign(admin_user.id, [{"role": "operator"}]).status_code == 409
    assert assign(operator_id, [{"role": "operator", "pole": "polo-2"}]).status_code == 422
    assert assign(operator_id, [{"role": "superadmin", "project": "outro"}]).status_code == 422
    assert operator.put(admin_api + "/permissions", headers=_invitation_headers(operator), json={"changes": []}).status_code == 403

    projects = {"piloto-a": ("polo-2", "Em produção"), "piloto-b": ("polo-1", "Em produção"),
                "piloto-tecnico": ("", "Em preparação")}
    articles = []
    config = admin.get(api + "/routing/settings").json()
    assert [row["poles"] for row in config["operations"] if row["id"] in {"montagem", "embalagem"}] == [
        ["polo-1", "polo-2"], ["polo-1", "polo-2"],
    ]
    assert [row["poles"] for row in config["operations"] if row["id"] == "corte"] == [["polo-2"]]
    try:
        # Exercise existing role restrictions with one cut operation in each polo.
        settings_update = json.loads(json.dumps(config))
        next(row for row in settings_update["operations"] if row["id"] == "corte")["poles"].append("polo-1")
        assert admin.put(api + "/routing/settings", headers=_invitation_headers(admin),
                         json=settings_update).status_code == 200
        for i, (project, (pole, state)) in enumerate(projects.items()):
            article, asset = f"artigo-{project}", f"desenho-{project}"
            articles.append(article)
            assert admin.put(api + "/lacoste/assets/" + asset, headers={
                **_invitation_headers(admin), "X-File-Name": f"{asset}.pdf",
            }, content=b"%PDF-1.4\n% synthetic fixture\n%%EOF").status_code == 200
            assert admin.put(api + "/lacoste/docs/artigos/" + article, headers=_invitation_headers(admin), json={
                "ref": f"PILOTO-REF-{i}", "nome": f"Artigo {i}",
                "codigos": [
                    {"uid": "c1", "peca": "Peça de corte", "processo": ["corte"], "qtd": 2},
                    {"uid": "m1", "peca": "Peça de montagem", "processo": ["montagem"], "qtd": 1},
                ],
                "processoArtigo": ["montagem", "embalagem"],
                "desenhosGerais": [{"id": asset, "nome": f"{asset}.pdf", "tipo": "pdf"}],
            }).status_code == 204
            assert admin.put(api + "/lacoste/docs/lojas/" + project, headers=_invitation_headers(admin), json={
                "nome": project, "estado": state,
                "itens": [{"uid": "item-piloto", "artigoId": article, "qtd": 1}],
            }).status_code == 204
            if pole:
                assert admin.put(f"{admin_api}/projects/{project}/pole", headers=_invitation_headers(admin),
                                 json={"pole": pole}).status_code == 200
                operation_base = f"{api}/pilot/projects/{project}/items/item-piloto/operations"
                assert mark(admin, project, "montagem", "record", ["m1"]).status_code == 403
                pending = admin.get(f"{api}/pilot/projects/{project}/items/item-piloto/marks").json()
                assert next(op for op in pending if op["sector"] == "montagem")["pole"] is None
                assert not next(op for op in pending if op["sector"] == "embalagem")["can_record"]
                for sector, assigned in (("corte", pole), ("montagem", "polo-1"), ("embalagem", "polo-2")):
                    assert admin.put(f"{operation_base}/{sector}/pole", headers=_invitation_headers(admin),
                                     json={"pole": assigned}).status_code == 204

        assert mark(operator, "piloto-a", "corte", "record", ["c1"]).status_code == 403
        assert operator.get(api + "/lacoste/assets/desenho-piloto-a").status_code == 403
        # Per-project scope is rejected for every role.
        assert assign(operator_id, [{"role": "technical", "project": "piloto-tecnico"}]).status_code == 422
        assert assign(operator_id, [{"role": "manager", "project": "piloto-a"}]).status_code == 422
        assert assign(operator_id, [{"role": "operator", "pole": "polo-2", "sector": "corte"}]).status_code == 200
        assert operator.get(api + "/auth/me").json()["access_pending"] is False
        # All active users see all projects; restrictions apply at matrix, pole and sector levels.
        scoped = operator.get(work_url).json()
        assert {project["id"] for project in scoped["projects"]} == {"piloto-a", "piloto-b", "piloto-tecnico"}
        project_a = next(project for project in scoped["projects"] if project["id"] == "piloto-a")
        item_a = project_a["items"][0]
        article_a = item_a["article_id"]
        operations = item_a["operations"]
        assert [(op["sector"], op["can_record"]) for op in operations] == [
            ("corte", True), ("montagem", False), ("embalagem", False),
        ]
        assert not item_a["editable"]
        assert operator.get(api + "/articles/" + article_a).status_code == 200
        assert operator.get(api + "/lacoste/assets/desenho-piloto-a").status_code == 200
        assert operator.get(api + "/lacoste/assets/desenho-piloto-b").status_code == 200
        assert operator.get(api + f"/articles/{article_a}/documents/{item_a['drawings'][0]['id']}").status_code == 200
        assert operator.get(api + "/lacoste/assets").status_code == 403
        assert operator.get(api + "/lacoste/backup/snapshot").status_code == 403
        fields = {"reference": "PILOTO-REF-2", "name": "Dados técnicos revistos", "description": "Teste",
                  "category": "", "dimensions": "12 × 34"}
        typed_article = next(row for row in operator.get(api + "/articles").json() if row["reference"] == "PILOTO-REF-2")
        assert operator.put(api + "/articles/" + typed_article["id"], headers=_invitation_headers(operator),
                            json=fields).status_code == 403
        assert mark(operator, "piloto-b", "corte", "record", ["c1"]).status_code == 403
        assert mark(operator, "piloto-a", "montagem", "record", ["m1"]).status_code == 403
        assert mark(operator, "piloto-a", "corte", "record", ["m1"]).status_code == 422
        assert mark(operator, "piloto-a", "corte", "record", ["c1"]).status_code == 204
        version = next(
            op["version"] for op in next(p for p in operator.get(work_url).json()["projects"] if p["id"] == "piloto-a")["items"][0]["operations"]
            if op["sector"] == "corte"
        )
        assert mark(operator, "piloto-a", "corte", "record", ["c1"]).status_code == 409
        assert mark(operator, "piloto-a", "corte", "correct", reason="Ajuste", version=version).status_code == 403
        assert mark(operator, "piloto-a", "corte", "flag", reason="Peça trocada", version=version).status_code == 204

        assert assign(manager_user.id, [{"role": "production", "pole": "polo-1"}]).status_code == 200
        pool_a = next(project for project in manager.get(work_url).json()["projects"] if project["id"] == "piloto-a")
        assert [(op["sector"], op["pole"]) for op in pool_a["items"][0]["operations"] if op["can_record"]] == [
            ("montagem", "polo-1"),
        ]
        assert mark(manager, "piloto-a", "corte", "correct", reason="Fora do polo").status_code == 403
        assert assign(manager_user.id, [{"role": "production", "pole": "polo-2", "sector": "montagem"}]).status_code == 200
        assert mark(manager, "piloto-a", "corte", "correct", reason="Fora do setor").status_code == 403
        export_url = api + "/pilot/projects/piloto-a/cut-list"
        assert manager.get(export_url).status_code == 403
        assert assign(manager_user.id, [{"role": "production", "pole": "polo-2"}]).status_code == 200
        pool_b = next(project for project in manager.get(work_url).json()["projects"] if project["id"] == "piloto-a")
        assert [(op["sector"], op["pole"]) for op in pool_b["items"][0]["operations"] if op["can_record"]] == [
            ("corte", "polo-2"), ("embalagem", "polo-2"),
        ]
        assert manager.get(export_url).status_code == 200
        assert "Peça de corte" in manager.get(export_url).text and "Peça de montagem" not in manager.get(export_url).text
        assert operator.get(export_url).status_code == 403
        current = next(op for op in pool_b["items"][0]["operations"] if op["sector"] == "corte")
        assert current["flagged"] and current["flag_reason"] == "Peça trocada"
        assert mark(manager, "piloto-a", "corte", "correct", version=current["version"]).status_code == 422
        assert mark(manager, "piloto-a", "corte", "correct", reason="Anulada após verificação",
                    version=current["version"]).status_code == 204
        assert admin.put(api + "/lacoste/docs/picagens/piloto-a~item-piloto~corte",
                         headers=_invitation_headers(admin), json={}).status_code == 403

        def change(action: str, role: str, previous: bool, allowed: bool):
            return admin.put(admin_api + "/permissions", headers=_invitation_headers(admin),
                             json={"changes": [{"action": action, "role": role, "previous": previous, "allowed": allowed}]})

        assert change("access.manage", "superadmin", True, False).status_code == 403
        assert change("marks.record", "operator", True, False).status_code == 200
        assert mark(operator, "piloto-a", "corte", "record", ["c1"]).status_code == 403
        assert change("marks.record", "operator", True, False).status_code == 409
        assert change("drawings.read", "operator", True, False).status_code == 200
        assert operator.get(api + "/lacoste/assets/desenho-piloto-a").status_code == 403
        with create_session_factory(auth_engine)() as db:
            audit = list(db.scalars(select(PermissionChange)))
            assert len(audit) == 2 and all(row.changed_by == admin_user.id and row.changed_at for row in audit)
            assert {row.action: row.reason for row in db.scalars(select(MarkEvent))} == {
                "record": "", "flag": "Peça trocada", "annul": "Anulada após verificação",
            }
        # Legacy matrix values cannot remove global access from the existing Superadmin.
        with auth_engine.begin() as conn:
            conn.execute(RolePermission.__table__.update().where(
                RolePermission.role == "superadmin", RolePermission.action == "marks.record",
            ).values(allowed=False))
        matrix = admin.get(admin_api + "/permissions").json()
        assert all(cell["allowed"]["superadmin"] for cell in matrix["actions"])
        assert change("work.read", "superadmin", True, False).status_code == 403
        assert change("cut.export", "superadmin", True, False).status_code == 403
        registered = admin.get(admin_api + "/users").json()
        assert next(row for row in registered if row["id"] == str(admin_user.id))["assignments"] == [
            {"role": "superadmin", "project": "", "pole": "", "sector": ""},
        ]
        for project, sector, component in (("piloto-a", "corte", "c1"), ("piloto-b", "montagem", "m1")):
            path = api + f"/pilot/projects/{project}/items/item-piloto/marks"

            def operation():
                listed = admin.get(path)
                assert listed.status_code == 200
                return next(row for row in listed.json() if row["sector"] == sector)

            assert admin.get(api + f"/lacoste/assets/desenho-{project}").status_code == 200
            assert admin.get(api + f"/pilot/projects/{project}/cut-list").status_code == 200
            assert operation()["can_record"] and operation()["can_correct"]
            assert mark(admin, project, sector, "record", [component], version=operation()["version"]).status_code == 204
            assert mark(admin, project, sector, "correct", [component], version=operation()["version"]).status_code == 422
            assert mark(admin, project, sector, "flag", reason="Verificar picagem",
                        version=operation()["version"]).status_code == 204
            assert mark(admin, project, sector, "correct", [component], reason="Picagem verificada",
                        version=operation()["version"]).status_code == 204
            assert mark(admin, project, sector, "annul", reason="Anulação autorizada",
                        version=operation()["version"]).status_code == 204
            assert operation()["completed"] == []
        # Operator can view marks on piloto-b (read-only), but cannot record there.
        op_marks_b = operator.get(api + "/pilot/projects/piloto-b/items/item-piloto/marks")
        assert op_marks_b.status_code == 200
        assert all(not row["can_record"] and not row["can_correct"] for row in op_marks_b.json())

        path_a = api + "/pilot/projects/piloto-a/items/item-piloto/marks"

        def operation_a(sector):
            return next(row for row in admin.get(path_a).json() if row["sector"] == sector)

        montage = operation_a("montagem")
        for action in ("record_all", "annul_all"):
            assert mark(operator, "piloto-a", "corte", action).status_code == 403
            assert mark(manager, "piloto-a", "montagem", action).status_code == 403
        assert assign(manager_user.id, [{"role": "production", "pole": "polo-1", "sector": "corte"}]).status_code == 200
        for action in ("record_all", "annul_all"):
            assert mark(manager, "piloto-a", "montagem", action).status_code == 403
        assert change("marks.correct", "technical", False, True).status_code == 200
        assert assign(manager_user.id, [
            {"role": "production", "pole": "polo-2"},
            {"role": "technical"},
        ]).status_code == 200
        assert change("marks.correct", "technical", True, False).status_code == 200
        assert assign(manager_user.id, [{"role": "production", "pole": "polo-1", "sector": "montagem"}]).status_code == 200
        assert change("marks.record_all", "operator", False, True).status_code == 200
        assert change("marks.record_all", "operator", True, False).status_code == 200
        assert change("marks.record_all", "production", True, False).status_code == 200
        assert mark(manager, "piloto-a", "montagem", "record_all").status_code == 403
        assert change("marks.record_all", "production", False, True).status_code == 200
        manager_op = next(row for row in manager.get(path_a).json() if row["sector"] == "montagem")
        assert manager_op["can_record_all"] and manager_op["can_annul_all"] and manager_op["can_record"]
        assert mark(manager, "piloto-a", "montagem", "record_all", ["m1"]).status_code == 422
        assert mark(admin, "piloto-a", "montagem", "record", ["m1"], version=montage["version"]).status_code == 204
        with create_session_factory(auth_engine)() as db:
            previous = db.get(OperationalRecord, ("picagens", "piloto-a~item-piloto~montagem")).data["comps"]["m1"]
        assert mark(manager, "piloto-a", "montagem", "record_all", version=montage["version"]).status_code == 409
        assert mark(manager, "piloto-a", "montagem", "record_all", version=operation_a("montagem")["version"]).status_code == 204
        montage = operation_a("montagem")
        assert montage["completed"] == ["m1", "__art"] and operation_a("embalagem")["completed"] == []
        assert mark(manager, "piloto-a", "montagem", "record_all", version=montage["version"]).status_code == 204
        assert mark(manager, "piloto-a", "montagem", "annul_all", version=montage["version"]).status_code == 422
        assert mark(manager, "piloto-a", "montagem", "annul_all", reason="Repetir montagem",
                    version=montage["version"]).status_code == 204
        assert operation_a("montagem")["completed"] == []
        with create_session_factory(auth_engine)() as db:
            batch = {row.action: row for row in db.scalars(select(MarkEvent).where(
                MarkEvent.actor_id == manager_user.id, MarkEvent.mark_id == "piloto-a~item-piloto~montagem",
            ))}
            assert batch["record_all"].result["comps"]["m1"] == previous
            assert batch["annul_all"].previous["comps"]["__art"]["por"] == str(manager_user.id)
            assert batch["annul_all"].result["comps"] == {} and batch["annul_all"].reason == "Repetir montagem"

        # A full shipment still completes eligible components and undo preserves manual marks.
        marks_path = api + "/pilot/projects/piloto-b/items/item-piloto/marks"
        corte = next(row for row in admin.get(marks_path).json() if row["sector"] == "corte")
        assert mark(admin, "piloto-b", "corte", "record", ["c1"], version=corte["version"]).status_code == 204
        shipment = {"lojaId": "piloto-b", "itemUid": "item-piloto", "artigoId": "artigo-piloto-b", "qtd": 1}
        base = api + "/lacoste/docs/envios/"
        for client, expected in ((operator, 403), (admin, 204), (admin, 204)):
            assert client.put(base + "pilot-admin-shipment", headers=_invitation_headers(client),
                              json=shipment).status_code == expected
        assert admin.put(base + "excess-shipment", headers=_invitation_headers(admin),
                         json=shipment).status_code == 422
        assert next(row for row in admin.get(marks_path).json() if row["sector"] == "montagem")["completed"] == ["m1", "__art"]
        assert admin.put(base + "pilot-admin-reversal", headers=_invitation_headers(admin),
                         json=shipment | {"qtd": -1, "tipo": "anulacao"}).status_code == 204
        completed = {row["sector"]: row["completed"] for row in admin.get(marks_path).json()}
        assert completed == {"corte": ["c1"], "montagem": [], "embalagem": []}
        with create_session_factory(auth_engine)() as db:
            audit = list(db.scalars(select(MarkEvent).where(MarkEvent.actor_id == admin_user.id)))
            assert {"record", "flag", "correct", "annul", "shipment", "shipment_undo"} == {row.action for row in audit}
            assert all(row.reason for row in audit if row.action != "record")

        # The first audited cut keeps the original transition out of preparation.
        prepare = api + "/pilot/projects/piloto-tecnico/items/item-piloto"
        assert admin.put(prepare + "/operations/corte/pole", headers=_invitation_headers(admin),
                         json={"pole": "polo-2"}).status_code == 204
        assert mark(operator, "piloto-tecnico", "corte", "record", ["c1"]).status_code == 403
        assert mark(admin, "piloto-tecnico", "corte", "record", ["c1"]).status_code == 204
        with create_session_factory(auth_engine)() as db:
            assert db.get(OperationalRecord, ("lojas", "piloto-tecnico")).data["estado"] == "Em produção"
    finally:
        with auth_engine.begin() as conn:
            conn.execute(RoutingSettings.__table__.update().values(
                revision=config["revision"], data={key: value for key, value in config.items() if key != "revision"},
            ))
            conn.execute(delete(OperationPole).where(OperationPole.project.in_(projects)))
            conn.execute(delete(ProjectPole).where(ProjectPole.project.in_(projects)))
            conn.execute(delete(OperationalRecord).where(OperationalRecord.id.in_([
                *projects, "piloto-a~item-piloto~corte", "piloto-a~item-piloto~montagem",
                "piloto-b~item-piloto~corte", "piloto-b~item-piloto~montagem",
                "pilot-admin-shipment", "pilot-admin-reversal", "piloto-b~item-piloto~embalagem",
                "piloto-tecnico~item-piloto~corte",
            ])))
            for action in ("marks.record", "drawings.read"):
                conn.execute(RolePermission.__table__.update().where(
                    RolePermission.role == "operator", RolePermission.action == action,
                ).values(allowed=True))
            conn.execute(RolePermission.__table__.update().where(
                RolePermission.role == "superadmin", RolePermission.action == "marks.record",
            ).values(allowed=True))
        for article in articles:
            assert admin.delete(f"{api}/lacoste/docs/artigos/{article}", headers=_invitation_headers(admin)).status_code == 204


def test_operational_admin_global_work_keeps_superadmin_boundaries(
    auth_engine: Engine, auth_settings: Settings, tmp_path,
) -> None:
    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    root_secret, lead_secret, worker_secret = (uuid4().hex for _ in range(3))
    root_account = _seed_user(auth_engine, settings, username="root.operacional", password=root_secret, is_superadmin=True)
    lead_account = _seed_user(auth_engine, settings, username="admin.operacional", password=lead_secret)
    worker_account = _seed_user(auth_engine, settings, username="operador.operacional", password=worker_secret)
    app = create_app(settings)
    root, lead, worker = (TestClient(app) for _ in range(3))
    api, management = "/api/v1", "/api/v1/admin"
    legacy, routing = api + "/lacoste", api + "/routing/settings"
    projects = {"operacional-p1": "polo-1", "operacional-p2": "polo-2"}
    article = "artigo-operacional"
    preparation = "operacional-preparacao"
    shipment = "envio-operacional-preparacao"
    assert _invitation_login(root, root_account.username, root_secret).status_code == 200
    assert _invitation_login(lead, lead_account.username, lead_secret).status_code == 200
    assert _invitation_login(worker, worker_account.username, worker_secret).status_code == 200

    def send(client, method, path, status, data=None):
        response = client.request(method, path, json=data,
                                  headers=_invitation_headers(client) if method != "GET" else {})
        assert response.status_code == status, (method, path, response.status_code)
        if status == 200:
            return response.json() if response.headers["content-type"].startswith("application/json") else response.text
        return None

    def assign(account, scopes, status=200):
        return send(root, "PUT", f"{management}/users/{account.id}/access", status,
                    {"active": True, "assignments": scopes})

    def operation(client, project, sector):
        return next(row for row in send(client, "GET", f"{api}/pilot/projects/{project}/items/item/marks", 200)
                    if row["sector"] == sector)

    def mark(client, project, sector, action, status=204, **fields):
        version = operation(root, project, sector)["version"]
        send(client, "POST", f"{api}/pilot/projects/{project}/items/item/marks/{sector}", status,
             {"action": action, "version": version, **fields})

    config = send(root, "GET", routing, 200)
    try:
        assert send(lead, "GET", api + "/auth/me", 200)["access_pending"]
        assign(lead_account, [{"role": "admin", "pole": "polo-1"}], 422)
        authorizations = assign(lead_account, [{"role": "admin"}])
        assert authorizations["assignments"] == [{"role": "admin", "project": "", "pole": "", "sector": ""}]
        assign(root_account, [{"role": "admin"}], 409)
        assign(worker_account, [{"role": "operator", "pole": "polo-2", "sector": "corte"}])
        session = send(lead, "GET", api + "/auth/me", 200)
        assert session["can_write_articles"] and not session["is_superadmin"] and not session["access_pending"]
        assert {"operation_pole.assign", "routing.manage", "marks.record_all"} <= set(session["profile_actions"])
        assert not {"access.manage", "data.backup"} & set(session["profile_actions"])
        matrix = {row["key"]: row for row in send(root, "GET", management + "/permissions", 200)["actions"]}
        assert all(matrix[action]["allowed"]["admin"] and "admin" not in matrix[action]["editable_roles"]
                   for action in ("marks.record_all", "operation_pole.assign", "routing.manage"))
        assert not matrix["access.manage"]["allowed"]["admin"] and not matrix["data.backup"]["allowed"]["admin"]
        send(root, "PUT", management + "/permissions", 403, {"changes": [
            {"action": "work.read", "role": "admin", "previous": True, "allowed": False},
        ]})

        for path in ("/users", "/invitations", "/permissions", "/projects"):
            send(lead, "GET", management + path, 403)
        send(lead, "POST", management + "/invitations", 403, {"email": "ensaio@example.test"})
        send(lead, "PUT", management + "/permissions", 403, {"changes": []})
        send(lead, "PUT", f"{management}/users/{lead_account.id}/access", 403,
             {"active": True, "assignments": [{"role": "superadmin"}]})
        for path in ("/backup/snapshot", "/backup/assets/arquivo", "/assets"):
            send(lead, "GET", legacy + path, 403)
        send(lead, "POST", legacy + "/import/docs", 403, {"records": []})
        send(lead, "PUT", legacy + "/backup/assets/arquivo", 403)
        assert send(root, "GET", legacy + "/backup/snapshot", 200)["collections"] is not None

        send(worker, "GET", routing, 403)
        send(worker, "GET", legacy + "/project-types", 403)
        send(lead, "GET", legacy + "/project-types", 200)
        update = config | {"templates": config["templates"] + [
            {"id": "gama-admin-operacional", "name": "Ensaio operacional", "active": True, "steps": ["corte"]},
        ]}
        assert send(lead, "PUT", routing, 200, update)["templates"][-1]["id"] == "gama-admin-operacional"
        send(lead, "PUT", legacy + "/docs/artigos/" + article, 204, {
            "ref": "ADMIN-OPERACIONAL", "nome": "Artigo sintético",
            "codigos": [
                {"uid": "a", "peca": "Peça A", "qtd": 1, "processo": ["corte", "montagem"]},
                {"uid": "b", "peca": "Peça B", "qtd": 1, "processo": ["corte", "montagem"]},
            ],
        })
        for project, pole in projects.items():
            send(lead, "PUT", legacy + "/docs/lojas/" + project, 204, {
                "nome": "Projeto sintético", "estado": "Em produção", "itens": [{"uid": "item", "artigoId": article, "qtd": 1}],
            })
            path = f"{api}/pilot/projects/{project}/items/item/operations"
            assert operation(lead, project, "montagem")["pole"] is None
            send(worker, "PUT", path + "/montagem/pole", 403, {"pole": pole})
            send(lead, "PUT", path + "/montagem/pole", 204, {"pole": pole})
            send(lead, "PUT", path + "/corte/pole", 422, {"pole": "polo-1"})
            assert operation(lead, project, "montagem")["pole"] == pole
            mark(lead, project, "montagem", "record", components=["a"])
            mark(lead, project, "montagem", "record_all")
            assert set(operation(lead, project, "montagem")["completed"]) == {"a", "b"}
            other_pole = "polo-2" if pole == "polo-1" else "polo-1"
            send(lead, "PUT", path + "/montagem/pole", 409, {"pole": other_pole})
            mark(lead, project, "montagem", "correct", 422, components=["a"])
            mark(lead, project, "montagem", "correct", components=["a"], reason="Corrigir ensaio")
            mark(lead, project, "montagem", "annul_all", 422, reason=" ")
            mark(lead, project, "montagem", "annul_all", reason="Anular ensaio")
            assert operation(lead, project, "montagem")["completed"] == []
            mark(worker, project, "montagem", "record_all", 403)
            assert "Peça A" in send(lead, "GET", f"{api}/pilot/projects/{project}/cut-list?pole=polo-2", 200)

        with create_session_factory(auth_engine)() as db:
            events = list(db.scalars(select(MarkEvent).where(MarkEvent.actor_id == lead_account.id)))
            assert len(events) == 8 and {row.action for row in events} == {"record", "record_all", "correct", "annul_all"}
            assert all(row.reason for row in events if row.action in {"correct", "annul_all"})
        send(lead, "PUT", legacy + "/docs/lojas/" + preparation, 204, {
            "nome": "Preparação de ensaio", "estado": "Em preparação",
            "itens": [{"uid": "item", "artigoId": article, "qtd": 1}],
        })
        raw_mark = legacy + "/docs/picagens/" + preparation + "~item~corte"
        send(lead, "PUT", raw_mark, 403, {"lojaId": preparation, "itemUid": "item", "setor": "corte"})
        send(lead, "PUT", legacy + "/docs/envios/" + shipment, 204, {
            "lojaId": preparation, "itemUid": "item", "artigoId": article, "qtd": 1,
        })
        send(lead, "DELETE", raw_mark, 403)
        with create_session_factory(auth_engine)() as db:
            assert db.get(OperationalRecord, ("lojas", preparation)).data["estado"] == "Em produção"
            proof = db.scalar(select(MarkEvent).where(MarkEvent.mark_id == preparation + "~item~corte"))
            assert proof.action == "shipment" and proof.actor_id == lead_account.id
        assert {shop["id"] for shop in send(lead, "GET", legacy + "/snapshot", 200)["collections"]["lojas"]} >= projects.keys()
        assign(lead_account, [])
        assert send(lead, "GET", api + "/auth/me", 200)["access_pending"]
        send(lead, "GET", routing, 403)
        send(lead, "GET", legacy + "/snapshot", 403)
    finally:
        with auth_engine.begin() as conn:
            conn.execute(delete(OperationPole).where(OperationPole.project.in_(projects)))
            conn.execute(delete(OperationalRecord).where(OperationalRecord.id.in_((
                *projects, *(project + "~item~montagem" for project in projects),
                preparation, preparation + "~item~corte", shipment,
            ))))
            conn.execute(RoutingSettings.__table__.update().values(
                revision=config["revision"], data={key: value for key, value in config.items() if key != "revision"},
            ))
        send(root, "DELETE", legacy + "/docs/artigos/" + article, 204)


def test_pilot_concurrent_admin_removal_keeps_one_active_superadmin(
    auth_engine: Engine, auth_settings: Settings,
) -> None:
    password = uuid4().hex
    accounts = [_seed_user(auth_engine, auth_settings, username=name, password=password, is_superadmin=True)
                for name in ("admin.piloto.a", "admin.piloto.b")]
    app = create_app(auth_settings)
    clients = [TestClient(app), TestClient(app)]
    for client, user in zip(clients, accounts, strict=True):
        assert _invitation_login(client, user.username, password).status_code == 200
    start = Barrier(2)

    def deactivate(index: int) -> int:
        client = clients[index]
        headers = _invitation_headers(client)
        start.wait(timeout=10)
        return client.put(f"/api/v1/admin/users/{accounts[1 - index].id}/access", headers=headers,
                          json={"active": False, "assignments": []}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        # Each actor targets the other. The loser is either already logged out or fails the locked role check.
        success, denied = sorted(pool.map(deactivate, range(2)))
        assert success == 200 and denied in (401, 403)
    with create_session_factory(auth_engine)() as db:
        assert len(list(db.scalars(select(UserAccount).where(UserAccount.active, UserAccount.is_superadmin)))) == 1


def test_routing_settings_template_lifecycle_and_permissions(auth_engine: Engine, auth_settings: Settings) -> None:
    password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.gamas", password=password, is_superadmin=True)
    _seed_user(auth_engine, auth_settings, username="operador.gamas", password=password)
    app = create_app(auth_settings)
    admin, regular = TestClient(app), TestClient(app)
    assert _invitation_login(admin, "admin.gamas", password).status_code == 200
    assert _invitation_login(regular, "operador.gamas", password).status_code == 200
    base = "/api/v1/routing/settings"
    doc = "/api/v1/lacoste/docs/artigos/gama-ensaio"
    original = admin.get(base).json()
    assert regular.get(base).status_code == 403
    assert regular.put(base, headers=_invitation_headers(regular), json=original).status_code == 403
    assert admin.put(base, json=original).status_code == 403

    def save(settings):
        return admin.put(base, headers=_invitation_headers(admin), json=settings)

    try:
        config = json.loads(json.dumps(original))
        config["templates"] = [
            {"id": "gama-a", "name": "Gama A", "active": True, "steps": ["corte", "orlagem"]},
            {"id": "gama-b", "name": "Gama B", "active": True, "steps": ["folha"]},
        ]
        created = save(config)
        assert created.status_code == 200
        assert save(config).status_code == 409
        config = created.json()
        config["templates"][0]["name"] = "Gama A revista"
        config["rules"]["edges"] = ["orlagem", "polimento"]
        next(operation for operation in config["operations"] if operation["id"] == "embalagem")["poles"] = ["polo-2"]
        config = save(config).json()
        with create_session_factory(auth_engine)() as db:
            routing = Routing(db)
            assert routing.eligible("embalagem") == ["polo-2"]
            assert routing.pole_for("projeto-sintetico", "item", "embalagem") is None
            assert routing.pole_for("projeto-sintetico", "item", "corte") == "polo-2"
        assert config["templates"][0]["name"] == "Gama A revista"
        assert config["rules"]["edges"] == ["orlagem", "polimento"]
        payload = {"ref": "GAMA-ENSAIO", "nome": "Artigo sintético", "codigos": [
            {"uid": "peca-estavel", "peca": "Peça sintética", "processo": ["corte", "orlagem"], "gamaId": "gama-a"},
        ]}
        assert admin.put(doc, headers=_invitation_headers(admin), json=payload).status_code == 204
        config["templates"].pop(1)
        config = save(config).json()
        assert len(config["templates"]) == 1
        attempt = save(config | {"templates": []})
        assert attempt.status_code == 409 and attempt.json()["error"]["code"] == "template_in_use"
        config["templates"][0]["active"] = False
        config = save(config).json()
        assert not config["templates"][0]["active"]
        assert admin.put(doc, headers=_invitation_headers(admin), json=payload).status_code == 204
        assert admin.put(doc + "-nova", headers=_invitation_headers(admin),
                         json=payload | {"ref": "GAMA-NOVA"}).status_code == 422
        article = next(row["data"] for row in admin.get("/api/v1/lacoste/snapshot").json()["collections"]["artigos"]
                       if row["id"] == "gama-ensaio")
        assert article["codigos"] == payload["codigos"]
    finally:
        assert admin.delete(doc, headers=_invitation_headers(admin)).status_code == 204
        with auth_engine.begin() as conn:
            conn.execute(RoutingSettings.__table__.update().values(
                revision=original["revision"], data={key: value for key, value in original.items() if key != "revision"},
            ))


def test_project_type_configuration_and_backup_round_trip(auth_engine: Engine, auth_settings: Settings) -> None:
    password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.tipos", password=password, is_superadmin=True)
    _seed_user(auth_engine, auth_settings, username="operador.tipos", password=password)
    app = create_app(auth_settings)
    admin, regular = TestClient(app), TestClient(app)
    assert _invitation_login(admin, "admin.tipos", password).status_code == 200
    assert _invitation_login(regular, "operador.tipos", password).status_code == 200
    base = "/api/v1/lacoste"
    settings_path = base + "/project-types"
    kind_id = str(uuid4())
    project_id, old_id = uuid4().hex, uuid4().hex
    project, old = (base + "/docs/lojas/" + identifier for identifier in (project_id, old_id))
    settings = admin.get(settings_path).json()
    assert [row["name"] for row in settings["types"]] == [
        "Home Living", "Hotelaria", "Espaço Comercial", "Escritório", "Especial", "Restauração", "Educação", "Saúde", "Outros",
    ]
    assert regular.get(settings_path).status_code == 403
    assert regular.put(settings_path, headers=_invitation_headers(regular), json=settings).status_code == 403

    def save(types):
        current = admin.get(settings_path).json()
        return admin.put(settings_path, headers=_invitation_headers(admin),
                         json={"revision": current["revision"], "types": types})

    def put(path, data):
        return admin.put(path, headers=_invitation_headers(admin), json=data)

    try:
        assert put(project + "?require_project_type=true", {"nome": "Novo"}).status_code == 422
        old_record = {"collection": "lojas", "id": old_id, "data": {"nome": "Projeto antigo"}}
        assert admin.post(base + "/import/docs", headers=_invitation_headers(admin),
                          json={"records": [old_record]}).status_code == 200
        assert put(old + "?require_project_type=true", {"nome": "Projeto antigo editado"}).status_code == 204
        kind = {"id": kind_id, "name": "Tipo sintético", "active": True}
        assert save([kind, *settings["types"]]).status_code == 200
        assert put(project + "?require_project_type=true", {"nome": "Novo", "projectTypeId": kind_id}).status_code == 204
        assert save(settings["types"]).status_code == 409
        kind.update(name="Tipo personalizado arquivado", active=False)
        assert save([kind, *settings["types"]]).status_code == 200
        assert put(old + "?require_project_type=true", {"nome": "Antigo", "projectTypeId": kind_id}).status_code == 422
        assert put(project + "?require_project_type=true",
                   {"nome": "Novo editado", "projectTypeId": kind_id}).status_code == 204
        copy = admin.get(base + "/backup/snapshot").json()
        saved_project = next(row for row in copy["collections"]["lojas"] if row["id"] == project_id)
        assert saved_project["data"]["projectTypeId"] == kind_id
        for path in (project,):
            assert admin.delete(path, headers=_invitation_headers(admin)).status_code == 204
        assert save(settings["types"]).status_code == 200
        response = admin.post(base + "/import/docs", headers=_invitation_headers(admin), json={
            "replace": True, "records": [saved_project | {"collection": "lojas"}],
            "project_type_settings": {"types": copy["project_type_settings"]["types"]},
        })
        assert response.status_code == 200
        assert admin.get(settings_path).json()["types"][0] == kind
        records = admin.get(base + "/snapshot").json()["collections"]["lojas"]
        assert next(row for row in records if row["id"] == project_id) == saved_project
        assert "projectTypeId" not in next(row for row in records if row["id"] == old_id)["data"]
    finally:
        for path in (project, old):
            admin.delete(path, headers=_invitation_headers(admin))
        assert save(settings["types"]).status_code == 200


def test_customers_and_project_zones_lifecycle(auth_engine: Engine, auth_settings: Settings) -> None:
    password = uuid4().hex
    _seed_user(auth_engine, auth_settings, username="admin.clientes", password=password, is_superadmin=True)
    _seed_user(auth_engine, auth_settings, username="operador.clientes", password=password)
    app = create_app(auth_settings)
    admin, regular = TestClient(app), TestClient(app)
    assert _invitation_login(admin, "admin.clientes", password).status_code == 200
    assert _invitation_login(regular, "operador.clientes", password).status_code == 200
    base = "/api/v1/lacoste"
    customers_path = base + "/customers"
    customer_id = str(uuid4())
    project_id, article_id = uuid4().hex, uuid4().hex
    project_path = base + "/docs/lojas/" + project_id
    article_path = base + "/docs/artigos/" + article_id

    initial = admin.get(customers_path).json()
    assert regular.get(customers_path).status_code == 403
    assert regular.put(customers_path, headers=_invitation_headers(regular), json=initial).status_code == 403

    def save_customers(rows):
        current = admin.get(customers_path).json()
        return admin.put(customers_path, headers=_invitation_headers(admin),
                         json={"revision": current["revision"], "customers": rows})

    def put(path, data):
        return admin.put(path, headers=_invitation_headers(admin), json=data)

    try:
        # Reject unknown customer on project and article.
        assert put(project_path, {"nome": "Edifício Sintético", "customerId": customer_id}).status_code == 422
        assert put(article_path, {"ref": f"SYN-{article_id[:8]}", "nome": "Armário", "customerId": customer_id}).status_code == 422

        customer = {"id": customer_id, "name": "Cliente Sintético", "active": True}
        assert save_customers([customer, *initial["customers"]]).status_code == 200
        # Duplicate names rejected.
        assert save_customers([
            customer, {"id": str(uuid4()), "name": "cliente sintético", "active": True}, *initial["customers"],
        ]).status_code == 422

        # Save article and project with customer + hierarchical zones.
        assert put(article_path, {
            "ref": f"SYN-{article_id[:8]}", "nome": "Secretária Sintética", "customerId": customer_id,
        }).status_code == 204
        assert put(project_path, {
            "nome": "Edifício Sintético",
            "customerId": customer_id,
            "zonas": [
                {"id": "z-piso-1", "nome": "Piso 1", "parentId": ""},
                {"id": "z-sala-a", "nome": "Sala A", "parentId": "z-piso-1"},
            ],
            "itens": [{"uid": "it-1", "artigoId": article_id, "qtd": 3, "zonaId": "z-sala-a"}],
        }).status_code == 204

        # Reject zone cycles and invalid item zone references.
        assert put(project_path, {
            "nome": "Edifício Sintético",
            "customerId": customer_id,
            "zonas": [
                {"id": "z-a", "nome": "Zona A", "parentId": "z-b"},
                {"id": "z-b", "nome": "Zona B", "parentId": "z-a"},
            ],
            "itens": [],
        }).status_code == 422
        assert put(project_path, {
            "nome": "Edifício Sintético",
            "customerId": customer_id,
            "zonas": [{"id": "z-piso-1", "nome": "Piso 1"}],
            "itens": [{"uid": "it-1", "artigoId": article_id, "qtd": 1, "zonaId": "z-inexistente"}],
        }).status_code == 422

        # Customer in use cannot be deleted, only archived.
        assert save_customers(initial["customers"]).status_code == 409
        archived = {**customer, "active": False}
        assert save_customers([archived, *initial["customers"]]).status_code == 200
        # Existing project keeps archived customer; snapshot exposes customers.
        snap = admin.get(base + "/snapshot").json()
        assert any(row["id"] == customer_id for row in snap["customers"])
        assert put(project_path, {"nome": "Edifício Editado", "customerId": customer_id, "itens": []}).status_code == 204

        # Backup round-trip preserves customer settings.
        backup = admin.get(base + "/backup/snapshot").json()
        assert any(row["id"] == customer_id for row in backup["customer_settings"]["customers"])
    finally:
        admin.delete(project_path, headers=_invitation_headers(admin))
        admin.delete(article_path, headers=_invitation_headers(admin))
        assert save_customers(initial["customers"]).status_code == 200


def test_admin_lifecycle_sessions_history_and_csrf(auth_engine: Engine, auth_settings: Settings) -> None:
    password = uuid4().hex
    root = _seed_user(auth_engine, auth_settings, username="root.lifecycle", password=password, is_superadmin=True)
    operational = _seed_user(auth_engine, auth_settings, username="admin.lifecycle", password=password)
    worker = _seed_user(auth_engine, auth_settings, username="worker.lifecycle", password=password)
    app = create_app(auth_settings)
    owner, admin, first, second = (TestClient(app) for _ in range(4))
    for client, user in ((owner, root), (admin, operational), (first, worker), (second, worker)):
        assert _invitation_login(client, user.username, password).status_code == 200
    base = "/api/v1/admin/users"
    url = f"{base}/{worker.id}"
    headers = _invitation_headers(owner)
    assert owner.put(f"{base}/{operational.id}/access", headers=headers,
                     json={"assignments": [{"role": "admin"}]}).status_code == 200
    assert admin.get("/api/v1/auth/me").json()["can_write_articles"]
    for method, path, body in (
        ("DELETE", url, None), ("PATCH", url + "/status", {"active": False}),
        ("PATCH", url + "/status", {"active": True}), ("DELETE", f"/api/v1/admin/invitations/{uuid4()}", None),
    ):
        assert owner.request(method, path, json=body).status_code == 403
        assert admin.request(method, path, json=body, headers=_invitation_headers(admin)).status_code == 403
    own = f"{base}/{root.id}"
    assert owner.delete(own, headers=headers).json()["error"]["code"] == "last_superadmin"
    _seed_user(auth_engine, auth_settings, username="second.root", is_superadmin=True)
    assert owner.delete(own, headers=headers).json()["error"]["code"] == "own_account"
    assert owner.patch(own + "/status", headers=headers, json={"active": False}).status_code == 409
    assert owner.put(own + "/access", headers=headers, json={"active": False, "assignments": []}).status_code == 409
    assert owner.patch(url + "/status", headers=headers, json={"active": False}).json()["active"] is False
    assert _invitation_login(TestClient(app), worker.username, password).status_code == 401
    assert first.get("/api/v1/auth/me").status_code == 401
    assert owner.patch(url + "/status", headers=headers, json={"active": True}).json()["active"] is True
    assert second.get("/api/v1/auth/me").status_code == 401
    assert _invitation_login(first, worker.username, password).status_code == 200
    assert owner.delete(url, headers=headers).status_code == 409
    for active in (False, True):
        assert owner.put(url + "/access", headers=headers,
                         json={"active": active, "assignments": []}).status_code == 200
    assert first.get("/api/v1/auth/me").status_code == 401
    with create_session_factory(auth_engine)() as db:
        assert all(session.revoked_at for session in db.scalars(select(AuthSession).where(AuthSession.user_id == worker.id)))
        events = db.scalars(select(AuditEvent).where(AuditEvent.entity_id == worker.id).order_by(AuditEvent.occurred_at)).all()
        assert [event.action for event in events] == ["deactivate", "reactivate"] * 2
        assert all(event.actor_id == root.id for event in events)


def test_admin_user_profile_update_preserves_identity_and_access(
    auth_engine: Engine, auth_settings: Settings,
) -> None:
    root_password, admin_password, worker_password = (uuid4().hex for _ in range(3))
    root = _seed_user(auth_engine, auth_settings, username="root.user-edit", password=root_password, is_superadmin=True)
    operational = _seed_user(auth_engine, auth_settings, username="admin.user-edit", password=admin_password)
    worker = _seed_user(auth_engine, auth_settings, username="worker.user-edit", password=worker_password)
    duplicate = _seed_user(auth_engine, auth_settings, username="duplicate.user-edit")
    with transactional_session(create_session_factory(auth_engine)) as db:
        worker_record = db.get(UserAccount, worker.id)
        worker_record.email = "worker@example.test"
        worker_record.created_by = root.id
        original_hash = worker_record.password_hash
        db.get(UserAccount, duplicate.id).email = "taken@example.test"

    app = create_app(auth_settings)
    owner, admin, existing_session = (TestClient(app) for _ in range(3))
    assert _invitation_login(owner, root.username, root_password).status_code == 200
    assert _invitation_login(admin, operational.username, admin_password).status_code == 200
    assert _invitation_login(existing_session, worker.username, worker_password).status_code == 200
    old_session_token = existing_session.cookies.get("famo_session")
    base = "/api/v1/admin/users"
    url = f"{base}/{worker.id}"
    headers = _invitation_headers(owner)
    initial_assignments = [
        {"role": role, "project": "", "pole": "", "sector": ""}
        for role in ("manager", "technical")
    ]
    assert owner.put(f"{url}/access", headers=headers,
                     json={"assignments": initial_assignments}).status_code == 200
    before = next(row for row in owner.get(base).json() if row["id"] == str(worker.id))

    update = {
        "display_name": "  Operador Atualizado  ",
        "email": "  Novo.Utilizador@Example.Test ",
        "assignments": initial_assignments,
    }
    assert owner.put(url, json=update).status_code == 403
    assert admin.put(url, headers=_invitation_headers(admin), json=update).status_code == 403
    assert owner.put(url, headers=headers, json={**update, "email": "inválido"}).status_code == 422
    assert owner.put(url, headers=headers, json={**update, "email": "taken@example.test"}).status_code == 409
    assert owner.put(f"{base}/{root.id}", headers=headers,
                     json={"display_name": "Root", "email": "root@example.test", "assignments": []}).status_code == 409

    saved = owner.put(url, headers=headers, json=update)
    assert saved.status_code == 200
    result = saved.json()
    assert result["id"] == str(worker.id)
    assert result["username"] == worker.username
    assert result["display_name"] == "Operador Atualizado"
    assert result["email"] == "novo.utilizador@example.test"
    assert result["created_by"] == str(root.id)
    assert result["created_at"] == before["created_at"]
    assert {row["role"] for row in result["assignments"]} == {"manager", "technical"}
    assert existing_session.cookies.get("famo_session") == old_session_token
    assert existing_session.get("/api/v1/auth/me").json()["user"]["display_name"] == "Operador Atualizado"
    assert _invitation_login(TestClient(app), worker.username, worker_password).status_code == 200

    changed_access = [
        {"role": role, "project": "", "pole": "", "sector": ""}
        for role in ("installation", "viewer")
    ]
    access_update = owner.put(url, headers=headers, json={
        "display_name": result["display_name"],
        "email": result["email"],
        "assignments": changed_access,
    })
    assert access_update.status_code == 200
    assert {row["role"] for row in access_update.json()["assignments"]} == {"installation", "viewer"}

    with create_session_factory(auth_engine)() as db:
        preserved = db.get(UserAccount, worker.id)
        assert preserved is not None
        assert preserved.username == worker.username and preserved.created_by == root.id
        assert preserved.password_hash == original_hash
        events = db.scalars(select(AuditEvent).where(
            AuditEvent.entity_id == worker.id, AuditEvent.action == "update_profile",
        ).order_by(AuditEvent.occurred_at)).all()
        assert len(events) == 2 and all(event.actor_id == root.id for event in events)
        assert {event.correlation_id for event in events} == {
            saved.headers["X-Correlation-ID"],
            access_update.headers["X-Correlation-ID"],
        }


def test_admin_password_reset_revokes_sessions_and_requires_new_password(
    auth_engine: Engine, auth_settings: Settings,
) -> None:
    root_password, admin_password, old_password, new_password = (uuid4().hex for _ in range(4))
    root = _seed_user(auth_engine, auth_settings, username="root.password-reset", password=root_password, is_superadmin=True)
    operational = _seed_user(auth_engine, auth_settings, username="admin.password-reset", password=admin_password)
    worker = _seed_user(auth_engine, auth_settings, username="worker.password-reset", password=old_password)
    app = create_app(auth_settings)
    owner, admin, first_session, second_session = (TestClient(app) for _ in range(4))
    assert _invitation_login(owner, root.username, root_password).status_code == 200
    assert _invitation_login(admin, operational.username, admin_password).status_code == 200
    assert _invitation_login(first_session, worker.username, old_password).status_code == 200
    assert _invitation_login(second_session, worker.username, old_password).status_code == 200

    base = f"/api/v1/admin/users/{worker.id}/password-reset"
    headers = _invitation_headers(owner)
    assert owner.post(base).status_code == 403
    assert admin.post(base, headers=_invitation_headers(admin)).status_code == 403
    assert owner.post(f"/api/v1/admin/users/{root.id}/password-reset", headers=headers).status_code == 409

    reset = owner.post(base, headers=headers)
    assert reset.status_code == 200
    assert reset.headers["Cache-Control"] == "private, no-store"
    temporary_password = reset.json()["temporary_password"]
    assert len(temporary_password) >= 32 and temporary_password != old_password
    assert "password_hash" not in reset.text
    assert first_session.get("/api/v1/auth/me").status_code == 401
    assert second_session.get("/api/v1/auth/me").status_code == 401
    assert _invitation_login(TestClient(app), worker.username, old_password).status_code == 401

    temporary_session = TestClient(app)
    temporary_login = _invitation_login(temporary_session, worker.username, temporary_password)
    assert temporary_login.status_code == 200
    assert temporary_login.json()["must_change_password"] is True
    for path in ("/api/v1/articles", "/api/v1/lacoste/snapshot", "/api/v1/admin/users"):
        assert temporary_session.get(path).status_code == 403
    assert temporary_session.post(
        "/api/v1/auth/change-password",
        headers=_invitation_headers(temporary_session),
        json={"password": temporary_password, "password_confirmation": temporary_password},
    ).status_code == 422
    old_temporary_session = temporary_session.cookies.get("famo_session")
    changed = temporary_session.post(
        "/api/v1/auth/change-password",
        headers=_invitation_headers(temporary_session),
        json={"password": new_password, "password_confirmation": new_password},
    )
    assert changed.status_code == 200
    assert changed.json()["must_change_password"] is False
    assert temporary_session.cookies.get("famo_session") != old_temporary_session
    assert _invitation_login(TestClient(app), worker.username, temporary_password).status_code == 401
    assert _invitation_login(TestClient(app), worker.username, new_password).status_code == 200

    second_reset = owner.post(base, headers=headers)
    assert second_reset.status_code == 200
    next_temporary_password = second_reset.json()["temporary_password"]
    assert next_temporary_password != temporary_password
    assert temporary_session.get("/api/v1/auth/me").status_code == 401
    assert _invitation_login(TestClient(app), worker.username, new_password).status_code == 401
    next_session = TestClient(app)
    next_login = _invitation_login(next_session, worker.username, next_temporary_password)
    assert next_login.status_code == 200 and next_login.json()["must_change_password"] is True

    with create_session_factory(auth_engine)() as db:
        sessions = list(db.scalars(select(AuthSession).where(AuthSession.user_id == worker.id)))
        live_session_id = UUID(next_login.json()["session"]["id"])
        assert all(session.revoked_at is not None for session in sessions if session.id != live_session_id)
        assert db.get(AuthSession, live_session_id).revoked_at is None
        events = db.scalars(select(AuditEvent).where(
            AuditEvent.entity_id == worker.id, AuditEvent.action == "password_reset",
        ).order_by(AuditEvent.occurred_at)).all()
        assert len(events) == 2 and all(event.actor_id == root.id for event in events)
        assert events[0].correlation_id == reset.headers["X-Correlation-ID"]
        assert events[1].correlation_id == second_reset.headers["X-Correlation-ID"]


def test_delete_unused_account_and_preserve_authorship(auth_engine: Engine, auth_settings: Settings) -> None:
    password = uuid4().hex
    root = _seed_user(auth_engine, auth_settings, username="root.delete", password=password, is_superadmin=True)
    owner = TestClient(create_app(auth_settings))
    assert _invitation_login(owner, root.username, password).status_code == 200
    headers = _invitation_headers(owner)
    base = "/api/v1/admin/users"
    created = owner.post(base, headers=headers, json={"email": "unused@example.test", "password": uuid4().hex})
    assert created.status_code == 201 and created.json()["deletion_blocked_reason"] is None
    target = UUID(created.json()["id"])
    deleted = owner.delete(f"{base}/{target}", headers=headers)
    assert deleted.status_code == 204
    assert owner.delete(f"{base}/{target}", headers=headers).status_code == 404
    with create_session_factory(auth_engine)() as db:
        assert db.get(UserAccount, target) is None
        event = db.scalars(select(AuditEvent).where(AuditEvent.entity_id == target)).one()
        assert event.actor_id == root.id and event.action == "delete"
        assert event.correlation_id == deleted.headers["X-Correlation-ID"]
    marker, auditor, author, supervisor, actor, creator = [
        _seed_user(auth_engine, auth_settings, username=name)
        for name in ("marks.test", "audit.test", "author.test", "poles.test", "events.test", "creator.test")
    ]
    key = "test-history-" + uuid4().hex
    with transactional_session(create_session_factory(auth_engine)) as db:
        db.add(OperationPole(project=key, item="one", sector="corte", pole="polo-2", assigned_by=supervisor.id))
        db.add(AuditEvent(actor_id=actor.id, entity_type="user_invitation", entity_id=uuid4(),
                          action="delete_expired", correlation_id="test"))
        db.get(UserAccount, marker.id).created_by = creator.id
        db.add(MarkEvent(mark_id=key, actor_id=marker.id, action="record", reason="", previous={}, result={}))
        db.add(PermissionChange(role="operator", action="marks.record", allowed=True, changed_by=auditor.id))
        db.add(OperationalRecord(collection="picagens", id=key, data={"comps": {"one": {"por": str(author.id)}}}))
    try:
        listed = {row["id"]: row for row in owner.get(base).json()}
        assert listed[str(root.id)]["is_current"]
        for user, reason in (
            (marker, "picagens"), (auditor, "permissões"), (author, "produção"),
            (supervisor, "polos"), (actor, "auditadas"), (creator, "outras contas"),
        ):
            assert reason in listed[str(user.id)]["deletion_blocked_reason"]
            refused = owner.delete(f"{base}/{user.id}", headers=headers)
            assert refused.status_code == 409 and reason in refused.json()["error"]["message"]
            assert owner.patch(f"{base}/{user.id}/status", headers=headers, json={"active": False}).status_code == 200
    finally:
        with auth_engine.begin() as conn:
            conn.execute(delete(OperationalRecord).where(OperationalRecord.id == key))


def test_delete_only_currently_expired_invitation(
    auth_engine: Engine, auth_settings: Settings, invitation_mailbox: list[EmailMessage],
) -> None:
    password = uuid4().hex
    root = _seed_user(auth_engine, auth_settings, username="root.expired", password=password, is_superadmin=True)
    client = TestClient(create_app(auth_settings.model_copy(update={"invite_mail_mode": "capture"})))
    assert _invitation_login(client, root.username, password).status_code == 200
    headers = _invitation_headers(client)
    base = "/api/v1/admin/invitations"
    item = client.post(base, headers=headers, json={"email": "expired@example.test"}).json()
    url = base + "/" + item["id"]

    def expire():
        with transactional_session(create_session_factory(auth_engine)) as db:
            invitation = db.get(UserInvitation, UUID(item["id"]))
            invitation.issued_at = datetime.now(UTC) - timedelta(days=2)
            invitation.expires_at = datetime.now(UTC) - timedelta(days=1)

    assert client.delete(url, headers=headers).status_code == 409
    expire()
    assert client.get(base).json()[0]["status"] == "expired"
    assert client.post(url + "/resend", headers=headers).json()["status"] == "pending"
    assert client.delete(url, headers=headers).status_code == 409
    assert client.post(url + "/revoke", headers=headers).json()["status"] == "revoked"
    expire()
    assert client.delete(url, headers=headers).status_code == 409
    assert client.post(url + "/resend", headers=headers).status_code == 200
    expire()
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(base).json() == []
    with create_session_factory(auth_engine)() as db:
        event = db.scalars(select(AuditEvent)).one()
        assert event.entity_type == "user_invitation" and str(event.entity_id) == item["id"]
        assert event.actor_id == root.id and event.action == "delete_expired"


def test_nine_roles_matrix_and_granular_enforcement(
    auth_engine: Engine, auth_settings: Settings, tmp_path,
) -> None:
    settings = auth_settings.model_copy(update={"document_storage_path": str(tmp_path)})
    passwords = {k: uuid4().hex for k in ("root", "gp", "gt", "rp", "log", "inst", "cons")}
    root_u = _seed_user(auth_engine, settings, username="root.roles", password=passwords["root"], is_superadmin=True)
    users = {
        k: _seed_user(auth_engine, settings, username=f"{k}.roles", password=passwords[k])
        for k in ("gp", "gt", "rp", "log", "inst", "cons")
    }
    app = create_app(settings)
    clients = {k: TestClient(app) for k in ("root", "gp", "gt", "rp", "log", "inst", "cons")}
    assert _invitation_login(clients["root"], root_u.username, passwords["root"]).status_code == 200
    for k, u in users.items():
        assert _invitation_login(clients[k], u.username, passwords[k]).status_code == 200

    api, admin_api = "/api/v1", "/api/v1/admin"
    root = clients["root"]

    matrix = root.get(admin_api + "/permissions").json()
    assert list(matrix["roles"].keys()) == [
        "superadmin", "admin", "manager", "technical", "production",
        "operator", "logistics", "installation", "viewer",
    ]
    by_key = {row["key"]: row for row in matrix["actions"]}
    assert len(by_key) == 40
    assert by_key["customers.manage"]["allowed"]["manager"] is True
    assert by_key["routing.manage"]["allowed"]["technical"] is True
    assert by_key["shipments.record"]["allowed"]["logistics"] is True
    assert by_key["access.manage"]["editable_roles"] == []
    assert by_key["permissions.manage"]["editable_roles"] == []
    assert "manager" in by_key["customers.manage"]["editable_roles"]

    role_map = {
        "gp": [{"role": "manager"}],
        "gt": [{"role": "technical"}],
        "rp": [{"role": "production"}],
        "log": [{"role": "logistics"}],
        "inst": [{"role": "installation"}],
        "cons": [{"role": "viewer"}],
    }
    for k, scopes in role_map.items():
        res = root.put(
            f"{admin_api}/users/{users[k].id}/access",
            headers=_invitation_headers(root),
            json={"active": True, "assignments": scopes},
        )
        assert res.status_code == 200, (k, res.text)

    try:
        # Gestor de Projeto: manages customers and creates projects, cannot delete projects or edit articles.
        gp = clients["gp"]
        assert gp.get(api + "/lacoste/customers").status_code == 200
        assert gp.get(api + "/routing/settings").status_code == 403
        assert gp.put(
            api + "/lacoste/docs/lojas/proj-roles",
            headers=_invitation_headers(gp),
            json={"nome": "Projeto Perfis", "estado": "Em preparação", "itens": []},
        ).status_code == 204
        assert gp.delete(api + "/lacoste/docs/lojas/proj-roles", headers=_invitation_headers(gp)).status_code == 403
        assert gp.put(
            api + "/lacoste/docs/artigos/art-roles",
            headers=_invitation_headers(gp),
            json={"ref": "R-ROLES", "nome": "Bloqueado"},
        ).status_code == 403

        # Gabinete Técnico: edits articles & routing settings, cannot manage customers or delete projects.
        gt = clients["gt"]
        assert gt.get(api + "/routing/settings").status_code == 200
        assert gt.get(api + "/lacoste/customers").status_code == 403
        assert gt.put(
            api + "/lacoste/docs/artigos/art-roles",
            headers=_invitation_headers(gt),
            json={"ref": "R-ROLES", "nome": "Móvel Teste", "codigos": [{"uid": "c1", "peca": "Tampo", "qtd": 1, "processo": ["corte"]}]},
        ).status_code == 204

        # Resp. Produção: can change project state, cannot rename project metadata, can record shipments.
        rp = clients["rp"]
        assert rp.put(
            api + "/lacoste/docs/lojas/proj-roles",
            headers=_invitation_headers(rp),
            json={"nome": "Nome Alterado", "estado": "Em produção", "itens": []},
        ).status_code == 403
        assert rp.put(
            api + "/lacoste/docs/lojas/proj-roles",
            headers=_invitation_headers(rp),
            json={"nome": "Projeto Perfis", "estado": "Em produção", "itens": []},
        ).status_code == 204

        # Consulta: can read snapshot, cannot mutate anything.
        cons = clients["cons"]
        assert cons.get(api + "/lacoste/snapshot").status_code == 200
        assert cons.put(
            api + "/lacoste/docs/lojas/proj-roles",
            headers=_invitation_headers(cons),
            json={"nome": "Projeto Perfis", "estado": "Expedida", "itens": []},
        ).status_code == 403
        assert cons.get(api + "/lacoste/customers").status_code == 403

        # Instalação & Logística /auth/me expose distinct profile_actions.
        inst_me = clients["inst"].get(api + "/auth/me").json()
        log_me = clients["log"].get(api + "/auth/me").json()
        assert "work.read" in inst_me["profile_actions"] and "fabrico.read" not in inst_me["profile_actions"]
        assert "shipments.record" in log_me["profile_actions"] and "projects.edit" not in log_me["profile_actions"]
        assert inst_me["profile_names"] == ["Instalação"]
        assert log_me["profile_names"] == ["Logística"]
        assert root.get(api + "/auth/me").json()["profile_names"] == ["Superadmin"]

        # Superadmin can toggle a matrix cell for viewer and effect is immediate.
        assert root.put(
            admin_api + "/permissions",
            headers=_invitation_headers(root),
            json={"changes": [{"action": "customers.manage", "role": "viewer", "previous": False, "allowed": True}]},
        ).status_code == 200
        assert cons.get(api + "/lacoste/customers").status_code == 200
        assert root.put(
            admin_api + "/permissions",
            headers=_invitation_headers(root),
            json={"changes": [{"action": "customers.manage", "role": "viewer", "previous": True, "allowed": False}]},
        ).status_code == 200
    finally:
        root.delete(api + "/lacoste/docs/lojas/proj-roles", headers=_invitation_headers(root))
        root.delete(api + "/lacoste/docs/artigos/art-roles", headers=_invitation_headers(root))
        for k in ("gp", "gt", "rp", "log", "inst", "cons"):
            root.put(
                f"{admin_api}/users/{users[k].id}/access",
                headers=_invitation_headers(root),
                json={"active": True, "assignments": []},
            )


def test_article_scopes_revisions_and_immutable_drawings(
    auth_engine: Engine, auth_settings: Settings, tmp_path,
) -> None:
    from app.modules.catalog.models import Article, Blob, LegacyArticleSnapshot
    from app.modules.identity.permissions import RoleAssignment
    from app.modules.lacoste.contract import internal_id

    source = tmp_path / "source"
    source.mkdir()
    settings = auth_settings.model_copy(update={"document_storage_path": str(source)})
    password = uuid4().hex
    technical = _seed_user(auth_engine, settings, username="gt.revisoes", password=password)
    viewer = _seed_user(auth_engine, settings, username="consulta.revisoes", password=password)
    admin = _seed_user(auth_engine, settings, username="admin.revisoes", password=password, is_superadmin=True)
    with transactional_session(create_session_factory(auth_engine)) as db:
        db.add_all([
            RoleAssignment(user_id=technical.id, role="technical", project="", pole="", sector=""),
            RoleAssignment(user_id=viewer.id, role="viewer", project="", pole="", sector=""),
        ])

    app = create_app(settings)
    gt, read_only, root = (TestClient(app) for _ in range(3))
    for client, username in ((gt, "gt.revisoes"), (read_only, "consulta.revisoes"), (root, "admin.revisoes")):
        assert _invitation_login(client, username, password).status_code == 200
    headers = _invitation_headers(gt)
    api = "/api/v1"
    ids = []
    blob_ids = []
    legacy_id = None
    projects = ("fam021-projeto-a", "fam021-projeto-b")
    try:
        for project in projects:
            assert gt.put(f"{api}/lacoste/docs/lojas/{project}", headers=headers,
                          json={"nome": project, "itens": []}).status_code == 204
        # The hierarchy is an FAM-022 fixture: only independent identities/revisions are created here.
        parts = {
            "CORPO-SINT": [{"uid": "costa", "peca": "COSTA-12", "qtd": 1, "ef": 12}],
            "MOB-SINT": [],
            "GAVETA-SINT": [],
            "FRENTE-SINT": [],
            "INTERIOR-SINT": [{"uid": "interior", "peca": "INTERIOR-12", "qtd": 1, "ef": 12}],
        }
        for reference, rows in parts.items():
            key = reference.lower()
            payload = {"ref": reference, "nome": reference, "codigos": rows}
            assert gt.put(f"{api}/lacoste/docs/artigos/{key}", headers=headers, json=payload).status_code == 204
            ids.append(internal_id("article", key))

        article_id = ids[0]
        path = f"{api}/articles/{article_id}"
        initial = gt.get(path + "/revisions").json()
        assert len(initial) == 1 and initial[0]["status"] == "draft"
        assert initial[0]["created_by"] == str(technical.id)
        assert len({gt.get(f"{api}/articles/{item}/revisions").json()[0]["id"] for item in ids}) == len(ids)
        assert gt.get(f"{api}/articles/{ids[-1]}").json()["components"][0]["final_thickness"] == 12
        assert read_only.get(path + "/revisions").status_code == 200
        assert read_only.post(path + "/revisions", headers=_invitation_headers(read_only),
                              json={"revision_code": "R1"}).status_code == 403
        assert read_only.post(path + f"/revisions/{initial[0]['id']}/approve",
                              headers=_invitation_headers(read_only)).status_code == 403

        fields = {"reference": "CORPO-SINT", "name": "Variante", "category": "", "description": "", "dimensions": ""}
        for project in projects:
            response = gt.post(f"{api}/articles", headers=headers, json={**fields, "project_id": project})
            assert response.status_code == 201
            assert response.json()["project_id"] == project
            ids.append(UUID(response.json()["id"]))
        assert gt.post(f"{api}/articles", headers=headers,
                       json={**fields, "project_id": projects[0]}).status_code == 409
        assert gt.post(f"{api}/articles", headers=headers,
                       json={**fields, "project_id": "projeto-inexistente"}).status_code == 422
        assert gt.put(f"{api}/lacoste/docs/lojas/{projects[1]}", headers=headers, json={
            "nome": projects[1], "itens": [{"uid": "item", "artigoId": str(ids[-2])}],
        }).status_code == 422

        pdf = b"%PDF-1.4\n% drawing synthetic\n%%EOF"
        upload = gt.post(path + "/documents?kind=general", headers={**headers, "X-File-Name": "sintetico.pdf"},
                         content=pdf)
        assert upload.status_code == 201
        document_id = upload.json()["documents"][0]["id"]
        blob_ids.append(document_id)
        legacy_pdf = b"%PDF-1.4\n% legacy only\n%%EOF"
        legacy_upload = gt.post(path + "/documents?kind=general", headers={**headers, "X-File-Name": "legado.pdf"},
                                content=legacy_pdf)
        assert legacy_upload.status_code == 201
        legacy_doc = next(row["id"] for row in legacy_upload.json()["documents"] if row["id"] != document_id)
        blob_ids.append(legacy_doc)
        assert gt.put(f"{api}/lacoste/docs/lojas/{projects[1]}", headers=headers, json={
            "nome": projects[1], "itens": [{"uid": "linha-legada", "artigoId": "corpo-sint", "qtd": 3}],
        }).status_code == 204
        snapshot = root.get(f"{api}/lacoste/backup/snapshot").json()
        legacy_project = next(row["data"] for row in snapshot["collections"]["lojas"] if row["id"] == projects[1])
        legacy_line = legacy_project["itens"][0]
        legacy_id = UUID(legacy_line["legacySnapshotId"])
        assert "revisionId" not in legacy_line
        assert gt.delete(path + f"/documents/{legacy_doc}", headers=headers).status_code == 200
        assert read_only.get(f"{api}/lacoste/assets/{legacy_doc}").content == legacy_pdf
        assert gt.put(f"{api}/lacoste/assets/{legacy_doc}",
                      headers={**headers, "X-File-Name": "substituicao.pdf"}, content=pdf).status_code == 409
        bom_path = path + f"/revisions/{initial[0]['id']}/bom"
        bom = gt.put(bom_path, headers=headers, json={"version": 0, "lines": [
            {"id": str(uuid4()), "kind": "assembly", "name": "Corpo", "quantity": 1},
        ]})
        assert bom.status_code == 200
        approval = gt.post(path + f"/revisions/{initial[0]['id']}/approve?bom_version=1", headers=headers)
        assert approval.status_code == 200
        assert approval.json()["approved_by"] == str(technical.id)
        assert approval.json()["snapshot"]["article"]["components"][0]["final_thickness"] == 12
        assert gt.put(f"{api}/lacoste/docs/lojas/{projects[0]}", headers=headers, json={
            "nome": projects[0], "itens": [
                {"uid": "linha-a", "artigoId": "corpo-sint", "revisionId": initial[0]["id"], "qtd": 1},
            ],
        }).status_code == 204
        assert gt.put(path, headers=headers, json=fields).status_code == 409
        assert gt.delete(path + f"/documents/{document_id}", headers=headers).status_code == 409
        assert gt.delete(path, headers=headers).status_code == 409
        assert gt.put(f"{api}/lacoste/docs/artigos/corpo-sint", headers=headers,
                      json={"ref": "CORPO-SINT", "nome": "Alterado"}).status_code == 409
        assert root.post(f"{api}/lacoste/import/docs", headers=_invitation_headers(root), json={
            "records": [{"collection": "artigos", "id": "corpo-sint", "data": {"ref": "CORPO-SINT"}}],
            "replace": True,
        }).status_code == 409
        assert gt.put(f"{api}/lacoste/assets/{document_id}", headers={**headers, "X-File-Name": "novo.pdf"},
                      content=b"%PDF-1.4\n% replacement\n%%EOF").status_code == 409

        draft = gt.post(path + "/revisions", headers=headers, json={"revision_code": "R1"})
        assert draft.status_code == 201
        assert draft.json()["supersedes_id"] == initial[0]["id"]
        assert gt.delete(path + f"/documents/{document_id}", headers=headers).status_code == 200
        assert gt.put(f"{api}/lacoste/docs/artigos/corpo-sint", headers=headers, json={
            "ref": "CORPO-SINT", "nome": "Alterado B", "revisao": "R1",
            "codigos": [{"uid": "costa-b", "peca": "COSTA-B", "qtd": 1, "ef": 19}],
        }).status_code == 204
        pdf_b = b"%PDF-1.4\n% drawing synthetic B\n%%EOF"
        upload_b = gt.post(path + "/documents?kind=general", headers={**headers, "X-File-Name": "sintetico-b.pdf"},
                           content=pdf_b)
        assert upload_b.status_code == 201
        document_b_id = upload_b.json()["documents"][0]["id"]
        blob_ids.append(document_b_id)
        historical = path + f"/revisions/{initial[0]['id']}/documents/{document_id}"
        assert read_only.get(historical).content == pdf
        assert gt.post(path + f"/revisions/{draft.json()['id']}/approve", headers=headers).status_code == 200
        assert gt.put(f"{api}/lacoste/docs/lojas/{projects[0]}", headers=headers, json={
            "nome": projects[0], "itens": [
                {"uid": "linha-a", "artigoId": "corpo-sint", "revisionId": initial[0]["id"], "qtd": 1},
                {"uid": "linha-b", "artigoId": "corpo-sint", "qtd": 1},
            ],
        }).status_code == 204
        history = gt.get(path + "/revisions").json()
        assert {row["status"] for row in history} == {"approved", "obsolete"}
        assert read_only.get(historical).content == pdf
        work = read_only.get(f"{api}/pilot/work")
        assert work.status_code == 200
        project = next(project for project in work.json()["projects"] if project["id"] == projects[0])
        assert project["items"][0]["name"] == "CORPO-SINT"
        assert project["items"][0]["revision_id"] == initial[0]["id"]
        assert project["items"][0]["drawings"][0]["id"] == document_id
        assert project["items"][1]["name"] == "Alterado B"
        assert project["items"][1]["revision_id"] == draft.json()["id"]
        assert project["items"][1]["drawings"][0]["id"] == document_b_id

        legacy_work = next(row for row in work.json()["projects"] if row["id"] == projects[1])
        assert legacy_work["items"][0]["name"] == "CORPO-SINT"
        assert legacy_work["items"][0]["revision_id"] is None
        assert {doc["id"] for doc in legacy_work["items"][0]["drawings"]} == {document_id, legacy_doc}
        assert gt.put(f"{api}/lacoste/docs/lojas/{projects[1]}", headers=headers, json={
            **legacy_project, "itens": [{**legacy_line, "legacySnapshotId": str(uuid4())}],
        }).status_code == 409
        backup = root.get(f"{api}/lacoste/backup/snapshot").json()
        archived = [row for row in backup["revisions"] if UUID(row["article_id"]) in ids]
        assert any(row["id"] == initial[0]["id"] for row in archived)
        records = [
            {"collection": "artigos", **row} for row in backup["collections"]["artigos"]
            if internal_id("article", row["id"]) in ids
        ]
        records.extend({"collection": "lojas", **row} for row in backup["collections"]["lojas"]
                       if row["id"] in projects)
        legacy = [row for row in backup["legacy_snapshots"] if row["id"] == str(legacy_id)]
        assert len(legacy) == 1
        attachments = {}
        for key in blob_ids:
            download = root.get(f"{api}/lacoste/backup/assets/{key}")
            assert download.status_code == 200
            attachments[key] = download.content
        assert attachments == {document_id: pdf, document_b_id: pdf_b, legacy_doc: legacy_pdf}
        with transactional_session(create_session_factory(auth_engine)) as db:
            db.execute(delete(Article).where(Article.id.in_(ids)))
            db.execute(delete(LegacyArticleSnapshot).where(LegacyArticleSnapshot.id == legacy_id))
            db.execute(delete(Blob).where(Blob.id.in_(map(UUID, blob_ids))))
            db.execute(delete(OperationalRecord).where(
                OperationalRecord.collection == "lojas", OperationalRecord.id.in_(projects),
            ))
        target = tmp_path / "restored"
        target.mkdir()
        target_settings = settings.model_copy(update={"document_storage_path": str(target)})
        with TestClient(create_app(target_settings)) as restore:
            assert _invitation_login(restore, "admin.revisoes", password).status_code == 200
            restore_headers = _invitation_headers(restore)
            assert not list(target.iterdir())
            for key, contents in attachments.items():
                upload = restore.put(f"{api}/lacoste/backup/assets/{key}", content=contents,
                                     headers={**restore_headers, "X-File-Name": "sintetico.pdf"})
                assert upload.status_code == 200, upload.text
            restored = restore.post(f"{api}/lacoste/import/docs", headers=restore_headers, json={
                "records": records, "revisions": archived, "legacy_snapshots": legacy, "replace": False,
            })
            assert restored.status_code == 200, restored.text
            assert restored.json()["written"] == len(records)
            assert restore.get(path + "/revisions").json() == history
            assert restore.get(bom_path).json() == bom.json()
            assert restore.get(historical).content == pdf
            historical_b = path + f"/revisions/{draft.json()['id']}/documents/{document_b_id}"
            assert restore.get(historical_b).content == pdf_b
            legacy_response = restore.get(f"{api}/lacoste/assets/{legacy_doc}")
            assert legacy_response.content == legacy_pdf
            assert all((target / key).read_bytes() == contents for key, contents in attachments.items())
            restored_work = restore.get(f"{api}/pilot/work").json()["projects"]
            project = next(project for project in restored_work if project["id"] == projects[0])
            assert [(item["revision_id"], item["drawings"][0]["id"]) for item in project["items"]] == [
                (initial[0]["id"], document_id), (draft.json()["id"], document_b_id),
            ]
            project = next(project for project in restored_work if project["id"] == projects[1])
            assert project["items"][0]["id"] == "linha-legada"
            assert project["items"][0]["revision_id"] is None
            assert {doc["id"] for doc in project["items"][0]["drawings"]} == {document_id, legacy_doc}
    finally:
        with transactional_session(create_session_factory(auth_engine)) as db:
            db.execute(delete(Article).where(Article.id.in_(ids)))
            if legacy_id is not None:
                db.execute(delete(LegacyArticleSnapshot).where(LegacyArticleSnapshot.id == legacy_id))
            db.execute(delete(OperationalRecord).where(
                OperationalRecord.collection == "lojas", OperationalRecord.id.in_(projects),
            ))
        for client in (gt, read_only, root):
            client.close()


def test_bom_revision_graph_and_atomic_replacement(auth_engine: Engine, auth_settings: Settings) -> None:
    from app.modules.catalog.models import Article, ArticleRevision, BomLine
    from app.modules.identity.permissions import RoleAssignment

    password = uuid4().hex
    technician = _seed_user(auth_engine, auth_settings, username="gt.bom", password=password)
    viewer = _seed_user(auth_engine, auth_settings, username="leitor.bom", password=password)
    project = "sintetico-022"
    factory = create_session_factory(auth_engine)
    with transactional_session(factory) as db:
        db.add_all([
            RoleAssignment(user_id=technician.id, role="technical", project="", pole="", sector=""),
            RoleAssignment(user_id=viewer.id, role="viewer", project="", pole="", sector=""),
            OperationalRecord(collection="lojas", id=project, data={"nome": project, "itens": []}),
        ])
    ids = []
    app = create_app(auth_settings)
    with TestClient(app) as gt, TestClient(app) as reader:
        assert _invitation_login(gt, "gt.bom", password).is_success
        assert _invitation_login(reader, "leitor.bom", password).is_success
        headers = _invitation_headers(gt)

        def create(name, scope=None):
            article = gt.post("/api/v1/articles", headers=headers,
                              json={"name": name, "reference": name, "project_id": scope}).json()
            ids.append(UUID(article["id"]))
            url = f"/api/v1/articles/{ids[-1]}/revisions"
            return url + "/" + gt.get(url).json()[0]["id"]

        def put(url, lines, version=0):
            return gt.put(url + "/bom", json={"version": version, "lines": lines}, headers=headers)

        def link(url, name, kind="assembly"):
            return dict(id=str(uuid4()), child_revision_id=url.split("/")[-1], name=name,
                        reference=name, kind=kind, quantity=1)

        try:
            root = create("Móvel")
            screw = create("Parafuso")
            private = create("Parafuso", project)
            assert put(root, [link(screw, "Parafuso")]).status_code == 422
            for key in (screw, private):
                assert gt.post(key + "/approve", headers=headers).is_success
            assert put(root, [link(private, "Parafuso")]).status_code == 422
            body = dict(id=str(uuid4()), name="Corpo", kind="assembly", quantity=1)
            drawer = dict(id=str(uuid4()), name="Gaveta", kind="assembly", quantity=1)
            back = dict(id=str(uuid4()), name="Costa", kind="part", quantity=1, parent_id=body["id"],
                        raw_length=620, cut_length=610, raw_thickness=12, material="MDF")
            shared = link(screw, "Parafuso", "hardware")
            lines = [body, back, dict(shared, parent_id=body["id"], quantity=2), drawer,
                     dict(shared, id=str(uuid4()), parent_id=drawer["id"], quantity=4)]
            for bad in (0, -1, 1.5, True, "2"):
                assert put(root, [dict(body, quantity=bad)]).status_code == 422
            for invalid in ([body, body], [back], [dict(body, parent_id=body["id"])],
                            [dict(body, parent_id=drawer["id"]), dict(drawer, parent_id=body["id"])],
                            [body, back, dict(drawer, parent_id=back["id"])], [dict(shared, name="Outro")]):
                assert put(root, invalid).status_code == 422
            assert reader.put(root + "/bom", headers=_invitation_headers(reader),
                              json={"version": 0, "lines": lines}).status_code == 403
            saved = put(root, lines)
            assert saved.status_code == 200, saved.text
            assert saved.json()["version"] == 1
            with TestClient(app) as second:
                assert _invitation_login(second, "gt.bom", password).is_success
                stale = second.put(root + "/bom", json={"version": 0, "lines": []},
                                   headers=_invitation_headers(second))
                assert stale.status_code == 409
            assert put(root, [back], 1).status_code == 422
            assert gt.post(root + "/approve", headers=headers).status_code == 409
            assert gt.post(root + "/approve?bom_version=1", headers=headers).is_success
            assert put(root, [], 1).status_code == 409
            assert reader.get(root + "/bom").json() == saved.json()
            assert [row["quantity"] for row in saved.json()["lines"]] == [1, 1, 2, 1, 4]
            assert saved.json()["lines"][1]["raw_length"] == 620
            assert saved.json()["lines"][1]["cut_length"] == 610
            assert saved.json()["lines"][0]["reference"] == ""

            def draft(path):
                url = path.rsplit("/", 1)[0]
                return url + "/" + gt.post(url, headers=headers, json={"revision_code": "R1"}).json()["id"]

            new_screw = draft(screw)
            assert put(new_screw, [link(root, "Móvel")]).status_code == 422
            assert gt.post(new_screw + "/approve", headers=headers).is_success
            next_root = draft(root)
            assert gt.get(next_root + "/bom").json()["lines"] == saved.json()["lines"]
            assert put(next_root, [link(root, "Móvel")]).status_code == 422
            changed = put(next_root, [drawer, body, dict(back, quantity=3), shared,
                                      link(new_screw, "Parafuso", "hardware")])
            assert len(changed.json()["branches"]) == 2
            assert gt.post(next_root + "/approve?bom_version=1", headers=headers).is_success
            assert gt.get(root + "/bom").json() == saved.json()
            assert put(root, [], 1).status_code == 409
            outer = create("Exterior")
            nested = put(outer, [link(root, "Móvel")])
            assert len(nested.json()["branches"]) == 2
            assert nested.json()["branches"][root.split("/")[-1]]["lines"] == saved.json()["lines"]
        finally:
            with transactional_session(factory) as db:
                owned = select(ArticleRevision.id).where(ArticleRevision.article_id.in_(ids))
                db.execute(delete(BomLine).where(BomLine.revision_id.in_(owned)))
                db.execute(delete(Article).where(Article.id.in_(ids)))
                db.execute(delete(OperationalRecord).where(OperationalRecord.id == project))


def test_bom_template_uses_cut_list_without_changing_approved_revision(
    auth_engine: Engine, auth_settings: Settings,
) -> None:
    from app.modules.catalog.models import Article, ArticleRevision, BomLine
    from app.modules.identity.permissions import RoleAssignment
    from app.modules.lacoste.contract import internal_id

    password = uuid4().hex
    technician = _seed_user(auth_engine, auth_settings, username="gt.modelo", password=password)
    viewer = _seed_user(auth_engine, auth_settings, username="leitor.modelo", password=password)
    factory = create_session_factory(auth_engine)
    with transactional_session(factory) as db:
        db.add_all([
            RoleAssignment(user_id=technician.id, role="technical", project="", pole="", sector=""),
            RoleAssignment(user_id=viewer.id, role="viewer", project="", pole="", sector=""),
        ])
    key = "sim-022-modelo"
    article_id = internal_id("article", key)
    source_url = "/api/v1/lacoste/docs/artigos/" + key
    path = f"/api/v1/articles/{article_id}/revisions"
    cut_list = {
        "ref": "SIM-022-MODELO", "nome": "Móvel fictício", "revisao": "01", "qtdMoveis": 2,
        "codigos": [
            {"uid": "costa", "peca": "SIM-COSTA", "qtd": "4", "placa": "MDF",
             "cf": 284, "cc": 300, "lc": 85, "ec": 12, "acabamento": "Mate"},
            {"uid": "parafuso", "peca": "SIM-PARAFUSO", "qtd": "3", "grupo": "Ferragem"},
        ],
    }
    app = create_app(auth_settings)
    with TestClient(app) as gt, TestClient(app) as reader:
        assert _invitation_login(gt, "gt.modelo", password).is_success
        assert _invitation_login(reader, "leitor.modelo", password).is_success
        headers = _invitation_headers(gt)
        try:
            assert gt.put(source_url, headers=headers, json=cut_list).status_code == 204
            revision_a = gt.get(path).json()[0]["id"]
            original = path + f"/{revision_a}"
            start = reader.get(original + "/bom").json()
            assert start["version"] == 0 and start["template"] is True
            coast, screw = start["lines"]
            assert (coast["reference"], coast["quantity"], coast["material"], coast["finish"]) == (
                "SIM-COSTA", 2, "MDF", "Mate",
            )
            assert coast["cut_length"] == 300 and coast["raw_length"] is None
            assert screw["kind"] == "hardware" and screw["quantity"] is None
            with transactional_session(factory) as db:
                assert db.scalar(select(BomLine).where(BomLine.revision_id == UUID(revision_a))) is None

            assert gt.post(original + "/approve", headers=headers).is_success
            assert gt.put(original + "/bom", headers=headers,
                          json={"version": 0, "lines": [coast]}).status_code == 409
            assert reader.get(original + "/bom").json() == start
            created = gt.post(path, headers=headers, json={"revision_code": "02"})
            assert created.status_code == 201
            draft = path + "/" + created.json()["id"]
            assert gt.get(draft + "/bom").json() == start
            assert gt.put(draft + "/bom", headers=headers,
                          json={"version": 0, "lines": [coast, screw]}).status_code == 422
            saved = gt.put(draft + "/bom", headers=headers,
                           json={"version": 0, "lines": [coast, {**screw, "quantity": 2}]})
            assert saved.status_code == 200 and saved.json()["template"] is False
            assert gt.get(draft + "/bom").json() == saved.json()

            assert gt.put(draft + "/bom", headers=headers,
                          json={"version": 1, "lines": []}).is_success
            assert gt.get(draft + "/bom").json() == {
                "version": 2, "lines": [], "branches": {}, "template": False,
            }
            assert gt.post(draft + "/approve?bom_version=2", headers=headers).is_success
            subsequent = gt.post(path, headers=headers, json={"revision_code": "03"})
            copied = gt.get(path + "/" + subsequent.json()["id"] + "/bom").json()
            assert copied["lines"] == [] and copied["template"] is False
            assert reader.get(original + "/bom").json() == start
        finally:
            with transactional_session(factory) as db:
                owned = select(ArticleRevision.id).where(ArticleRevision.article_id == article_id)
                db.execute(delete(BomLine).where(BomLine.revision_id.in_(owned)))
                db.execute(delete(Article).where(Article.id == article_id))
