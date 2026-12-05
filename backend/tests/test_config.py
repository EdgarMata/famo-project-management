"""Unit tests for typed configuration, PostgreSQL URL safety, and logging."""

import json
import logging

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.logging import JsonLogFormatter, sanitize_log_payload


def _clear_all_app_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for env_var in (
        "APP_NAME",
        "APP_VERSION",
        "APP_ENV",
        "APP_DEBUG",
        "LOG_LEVEL",
        "API_PREFIX",
        "OPENAPI_ENABLED",
        "POSTGRES_HOST",
        "POSTGRES_PORT",
        "POSTGRES_DB",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "DB_CONNECT_TIMEOUT_SECONDS",
        "DB_POOL_SIZE",
        "DB_MAX_OVERFLOW",
        "DB_POOL_TIMEOUT_SECONDS",
        "DB_POOL_RECYCLE_SECONDS",
        "DB_REQUIRED",
    ):
        monkeypatch.delenv(env_var, raising=False)


def test_default_settings_are_safe_for_development(monkeypatch: pytest.MonkeyPatch) -> None:
    """Defaults must favor safe development without debug enabled or DB assumed."""
    _clear_all_app_env(monkeypatch)

    settings = Settings()

    assert settings.app_name == "FAMO — Gestão de Projetos"
    assert settings.app_version == "0.1.0"
    assert settings.app_env == "development"
    assert settings.app_debug is False
    assert settings.log_level == "INFO"
    assert settings.api_prefix == "/api/v1"
    assert settings.is_openapi_enabled is True
    assert settings.is_database_configured is False
    assert settings.is_database_required is False


def test_settings_load_from_environment_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    """Configuration must honor environment overrides and normalize values."""
    _clear_all_app_env(monkeypatch)
    monkeypatch.setenv("APP_NAME", "FAMO API Custom")
    monkeypatch.setenv("APP_VERSION", "0.1.0-test")
    monkeypatch.setenv("APP_ENV", "STAGING")
    monkeypatch.setenv("APP_DEBUG", "false")
    monkeypatch.setenv("LOG_LEVEL", "warning")
    monkeypatch.setenv("API_PREFIX", "api/v1/")
    monkeypatch.setenv("OPENAPI_ENABLED", "true")

    settings = Settings()

    assert settings.app_name == "FAMO API Custom"
    assert settings.app_version == "0.1.0-test"
    assert settings.app_env == "staging"
    assert settings.app_debug is False
    assert settings.log_level == "WARNING"
    assert settings.api_prefix == "/api/v1"
    assert settings.is_openapi_enabled is True
    assert settings.is_database_required is True


def test_production_disables_openapi_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production must not expose OpenAPI docs unless explicitly enabled."""
    _clear_all_app_env(monkeypatch)
    settings = Settings(app_env="production", app_debug=False, openapi_enabled=None)
    assert settings.is_openapi_enabled is False
    assert settings.is_database_required is True


def test_production_rejects_debug_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production configuration must fail fast if debug is enabled."""
    _clear_all_app_env(monkeypatch)
    with pytest.raises(ValidationError, match="APP_DEBUG"):
        Settings(app_env="production", app_debug=True)


def test_valid_postgresql_configuration_and_safe_url_building(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Valid PostgreSQL settings must safely encode special characters and mask secrets."""
    _clear_all_app_env(monkeypatch)
    raw_password = "dev@p:a/s#s%w?o&r d!"
    monkeypatch.setenv("POSTGRES_HOST", "famo-db")
    monkeypatch.setenv("POSTGRES_PORT", "5432")
    monkeypatch.setenv("POSTGRES_DB", "famo_dev")
    monkeypatch.setenv("POSTGRES_USER", "famo_app")
    monkeypatch.setenv("POSTGRES_PASSWORD", raw_password)
    monkeypatch.setenv("DB_CONNECT_TIMEOUT_SECONDS", "4")
    monkeypatch.setenv("DB_POOL_SIZE", "8")

    settings = Settings()

    assert settings.is_database_configured is True
    assert settings.db_connect_timeout_seconds == 4
    assert settings.db_pool_size == 8

    url = settings.build_sqlalchemy_url()
    assert url.drivername == "postgresql+psycopg"
    assert url.host == "famo-db"
    assert url.port == 5432
    assert url.database == "famo_dev"
    assert url.username == "famo_app"
    assert url.password == raw_password

    # Masked string representation must never expose the raw password.
    assert raw_password not in str(url)
    assert raw_password not in repr(settings)


def test_partial_postgresql_configuration_is_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Incomplete PostgreSQL settings must fail validation explicitly."""
    _clear_all_app_env(monkeypatch)
    monkeypatch.setenv("POSTGRES_HOST", "famo-db")
    monkeypatch.setenv("POSTGRES_DB", "famo_dev")

    with pytest.raises(ValidationError, match="Configuração PostgreSQL incompleta"):
        Settings()


def test_build_sqlalchemy_url_fails_when_unconfigured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Requesting a URL without DB configuration must raise ValueError."""
    _clear_all_app_env(monkeypatch)
    settings = Settings()
    with pytest.raises(ValueError, match="não definida"):
        settings.build_sqlalchemy_url()


def test_logging_redacts_secrets_and_includes_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """JSON logs must identify the environment and redact sensitive keys."""
    _clear_all_app_env(monkeypatch)
    settings = Settings(app_env="staging", app_version="0.1.0")
    formatter = JsonLogFormatter(settings)

    record = logging.LogRecord(
        name="app.test",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="Operação de diagnóstico",
        args=(),
        exc_info=None,
    )
    record.context = {
        "user": "tester",
        "password": "synthetic-secret-value",
        "nested": {"api_token": "synthetic-token", "safe_field": "ok"},
    }

    parsed = json.loads(formatter.format(record))

    assert parsed["environment"] == "staging"
    assert parsed["version"] == "0.1.0"
    assert parsed["context"]["user"] == "tester"
    assert parsed["context"]["password"] == "[REDACTED]"
    assert parsed["context"]["nested"]["api_token"] == "[REDACTED]"
    assert parsed["context"]["nested"]["safe_field"] == "ok"


def test_sanitize_log_payload_redacts_authorization_and_cookie() -> None:
    """Authorization headers and cookies must always be redacted."""
    cleaned = sanitize_log_payload(
        {"Authorization": "Bearer fake", "Cookie": "sid=123", "path": "/health"}
    )
    assert cleaned["Authorization"] == "[REDACTED]"
    assert cleaned["Cookie"] == "[REDACTED]"
    assert cleaned["path"] == "/health"
