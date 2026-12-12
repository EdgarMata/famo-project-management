"""Unit tests for authentication security primitives, password policy, config, and rate limiting."""

import json
import logging

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.logging import JsonLogFormatter
from app.modules.identity.password import (
    PasswordPolicyError,
    PasswordService,
    validate_password_policy,
)
from app.modules.identity.rate_limit import LoginRateLimiter
from app.modules.identity.security import (
    digest_opaque_token,
    generate_opaque_token,
    normalize_username,
    validate_display_name,
)


def _base_dev_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "app_env": "test",
        "app_debug": False,
        "postgres_host": None,
        "postgres_db": None,
        "postgres_user": None,
        "postgres_password": None,
        # Fast valid Argon2id params within OWASP bounds for unit tests
        "auth_argon2_time_cost": 2,
        "auth_argon2_memory_cost": 19456,
        "auth_argon2_parallelism": 1,
    }
    defaults.update(overrides)
    return Settings(**defaults)


def test_username_normalization_and_validation() -> None:
    """Usernames must normalize deterministically without requiring email format."""
    assert normalize_username("  Operador.Corte_01 ") == "operador.corte_01"
    assert normalize_username("GT-User99") == "gt-user99"
    assert normalize_username("abc") == "abc"

    for invalid in (
        "",
        "   ",
        "ab",
        "-leading-dash",
        ".leading-dot",
        "com espaco",
        "user@famo.pt",
        "joão.silva",
        "a" * 65,
    ):
        with pytest.raises(ValueError):
            normalize_username(invalid)


def test_display_name_validation() -> None:
    """Display name accepts accents/spaces when non-blank and rejects control characters."""
    assert validate_display_name("  Maria João — Gabinete Técnico  ") == "Maria João — Gabinete Técnico"
    for invalid in ("", "   ", "a" * 121, "nome\ninvalido"):
        with pytest.raises(ValueError):
            validate_display_name(invalid)


def test_password_policy_enforces_length_passphrases_and_no_silent_truncation() -> None:
    """Policy must enforce min >=12, allow long passphrases, reject >128 without truncation."""
    settings = _base_dev_settings()

    # Valid passphrase without arbitrary uppercase/symbol/digit requirements
    validate_password_policy(
        "madeira melamina corte orlagem oficina",
        settings=settings,
        username="operador01",
    )
    validate_password_policy("x" * 128, settings=settings, username="operador01")

    # Too short (<12)
    with pytest.raises(PasswordPolicyError, match="pelo menos 12"):
        validate_password_policy("curta123456", settings=settings, username="operador01")

    # Too long (>128) — explicit rejection, never silently truncated
    with pytest.raises(PasswordPolicyError, match="não pode exceder 128"):
        validate_password_policy("a" * 129, settings=settings, username="operador01")

    # Whitespace only
    with pytest.raises(PasswordPolicyError, match="espaços"):
        validate_password_policy(" " * 16, settings=settings, username="operador01")

    # Null byte or control characters
    with pytest.raises(PasswordPolicyError, match="nulos"):
        validate_password_policy("frase-valida-\x00-fim", settings=settings)
    with pytest.raises(PasswordPolicyError, match="controlo"):
        validate_password_policy("frase-valida-\n-fim", settings=settings)

    # Equal to username
    with pytest.raises(PasswordPolicyError, match="nome de utilizador"):
        validate_password_policy("operador_famo_01", settings=settings, username="operador_famo_01")


def test_argon2id_hashing_verification_salts_and_rehash_detection() -> None:
    """Argon2id hashes must use unique salts, verify accurately, and detect parameter upgrades."""
    weak_settings = _base_dev_settings(auth_argon2_time_cost=2, auth_argon2_memory_cost=19456)
    strong_settings = _base_dev_settings(auth_argon2_time_cost=3, auth_argon2_memory_cost=65536)

    weak_svc = PasswordService(weak_settings)
    strong_svc = PasswordService(strong_settings)

    raw_password = "frase-de-teste-famo-autenticacao-segura"
    hash_1 = weak_svc.hash_password(raw_password, username="tester01")
    hash_2 = weak_svc.hash_password(raw_password, username="tester01")

    assert hash_1.startswith("$argon2id$")
    assert hash_2.startswith("$argon2id$")
    assert hash_1 != hash_2  # Distinct random cryptographic salts
    assert raw_password not in hash_1

    assert weak_svc.verify_password(hash_1, raw_password) is True
    assert weak_svc.verify_password(hash_1, raw_password + "x") is False
    assert weak_svc.verify_password(hash_1, "a" * 200) is False  # Over max_length
    assert weak_svc.verify_password("not-a-valid-hash", raw_password) is False

    assert weak_svc.needs_rehash(hash_1) is False
    assert strong_svc.needs_rehash(hash_1) is True


def test_opaque_token_entropy_and_sha256_digest() -> None:
    """Opaque tokens must be high-entropy random values stored only as 64-char SHA-256 digests."""
    token_1 = generate_opaque_token()
    token_2 = generate_opaque_token()
    assert token_1 != token_2
    assert len(token_1) >= 40

    digest_1 = digest_opaque_token(token_1)
    assert len(digest_1) == 64
    assert digest_1 == digest_opaque_token(token_1)
    assert digest_1 != token_1
    assert digest_1 != digest_opaque_token(token_2)


def test_auth_settings_security_invariants() -> None:
    """Staging/production must enforce Secure cookies and coherent session/password timeouts."""
    # Secure cookie enforced by default in staging/production
    prod_settings = _base_dev_settings(app_env="production", auth_cookie_secure=None)
    assert prod_settings.is_auth_cookie_secure is True

    staging_settings = _base_dev_settings(app_env="staging", auth_cookie_secure=None)
    assert staging_settings.is_auth_cookie_secure is True

    # Disabling Secure cookie in staging or production must fail fast
    with pytest.raises(ValidationError, match="AUTH_COOKIE_SECURE"):
        _base_dev_settings(app_env="production", auth_cookie_secure=False)
    with pytest.raises(ValidationError, match="AUTH_COOKIE_SECURE"):
        _base_dev_settings(app_env="staging", auth_cookie_secure=False)

    # Local dev allows explicit HTTP exception
    dev_settings = _base_dev_settings(app_env="development", auth_cookie_secure=False)
    assert dev_settings.is_auth_cookie_secure is False

    # Idle timeout cannot exceed absolute session TTL
    with pytest.raises(ValidationError, match="SESSION_IDLE_TIMEOUT_MINUTES"):
        _base_dev_settings(session_ttl_minutes=60, session_idle_timeout_minutes=90)

    # Distinct session and CSRF cookie names required
    with pytest.raises(ValidationError, match="SESSION_COOKIE_NAME"):
        _base_dev_settings(session_cookie_name="same_cookie", csrf_cookie_name="same_cookie")


def test_rate_limiter_protects_without_global_account_lockout_and_recovers() -> None:
    """Rate limiter must limit abusive (ip, user) and ip bursts without locking other IPs, and recover."""
    now = 1000.0
    limiter = LoginRateLimiter(
        window_seconds=60,
        max_account_attempts=3,
        max_ip_attempts=5,
        clock=lambda: now,
    )

    # 3 failures from attacker IP against user 'ana'
    for _ in range(3):
        assert limiter.check_retry_after(client_ip="10.0.0.99", username="ana") is None
        limiter.record_failure(client_ip="10.0.0.99", username="ana")

    retry = limiter.check_retry_after(client_ip="10.0.0.99", username="ana")
    assert retry is not None and 1 <= retry <= 60

    # Legitimate user 'ana' from a different terminal IP is NOT locked out!
    assert limiter.check_retry_after(client_ip="10.0.0.10", username="ana") is None

    # Attacker IP spraying additional usernames hits IP-level cap (total 5 failures)
    limiter.record_failure(client_ip="10.0.0.99", username="bruno")
    limiter.record_failure(client_ip="10.0.0.99", username="carla")
    ip_retry = limiter.check_retry_after(client_ip="10.0.0.99", username="diogo")
    assert ip_retry is not None and 1 <= ip_retry <= 60

    # Recovery after sliding window expires
    now += 61.0
    assert limiter.check_retry_after(client_ip="10.0.0.99", username="ana") is None
    assert limiter.check_retry_after(client_ip="10.0.0.99", username="diogo") is None


def test_json_logger_redacts_password_hashes_and_token_digests() -> None:
    """JSON formatter must redact password_hash, token_digest, cookies, and tokens."""
    formatter = JsonLogFormatter(_base_dev_settings())
    record = logging.LogRecord(
        name="app.auth",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="Evento de autenticação",
        args=(),
        exc_info=None,
    )
    record.context = {
        "password_hash": "$argon2id$v=19$fake",
        "token_digest": "a" * 64,
        "csrf_token": "raw-csrf-value",
        "username": "operador01",
    }
    parsed = json.loads(formatter.format(record))
    assert parsed["context"]["password_hash"] == "[REDACTED]"
    assert parsed["context"]["token_digest"] == "[REDACTED]"
    assert parsed["context"]["csrf_token"] == "[REDACTED]"
    assert parsed["context"]["username"] == "operador01"
