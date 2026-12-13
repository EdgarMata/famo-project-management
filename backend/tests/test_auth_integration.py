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
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from smtplib import SMTPException
from threading import Barrier
from uuid import uuid4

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
from app.modules.identity.models import AuthSession, UserAccount, UserInvitation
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
            conn.execute(delete(AuthSession))
            conn.execute(delete(UserInvitation))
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

        sign_in("superadmin")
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
        assert client.get(source_path).status_code == 200
        assert client.get(document_path).content.startswith(b"%PDF-")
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
        assert client.get(fixture_pdf).content.startswith(b"%PDF-")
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
        for record in records:
            saved = next(row for row in payload[record["collection"]] if row["id"] == record["id"])
            assert saved["data"] == record["data"] or record["collection"] == "artigos"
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

        duplicate = {**source, "ref": "FAM016D-02", "nome": "Cópia sintética"}
        assert client.put(base + "/docs/artigos/copia-local", json=duplicate, headers=admin).status_code == 204
        assert client.delete(base + "/docs/artigos/" + article, headers=admin).status_code == 204
        assert client.get(base + "/snapshot").json()["collections"]["lojas"][0]["data"]["itens"][0]["artigoId"] == article
        assert client.get(base + "/assets/" + asset).content == pdf

        reader = sign_in("reader")
        assert client.get(base + "/assets/" + asset).status_code == 200
        assert client.delete(base + "/docs/lojas/" + shop, headers=reader).status_code == 403
        assert client.post(base + "/import/docs", json={"records": records}, headers=reader).status_code == 403
        admin = sign_in("superadmin")
        assert client.delete(base + "/docs/artigos/copia-local", headers=admin).status_code == 204
        assert client.get(base + "/assets/" + asset).status_code == 404
        for record in records[1:]:
            response = client.delete(base + "/docs/" + record["collection"] + "/" + record["id"], headers=admin)
            assert response.status_code == 204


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
    for action in ("revoke", "resend"):
        assert admin.post(f"{base}/{result['id']}/{action}", headers=_invitation_headers(admin)).status_code == 409
    assert _invitation_login(admin, "admin.convite", admin_password).json()["is_superadmin"] is True

    session = _invitation_login(invited, "novo.convite", new_password)
    assert session.status_code == 200
    assert session.json()["is_superadmin"] is False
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
