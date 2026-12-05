"""Unit tests for typed configuration and logging safety."""

import json
import logging

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.logging import JsonLogFormatter, sanitize_log_payload


def test_default_settings_are_safe_for_development(monkeypatch: pytest.MonkeyPatch) -> None:
    """Defaults must favor safe development without debug enabled."""
    for env_var in (
        "APP_NAME",
        "APP_VERSION",
        "APP_ENV",
        "APP_DEBUG",
        "LOG_LEVEL",
        "API_PREFIX",
        "OPENAPI_ENABLED",
    ):
        monkeypatch.delenv(env_var, raising=False)

    settings = Settings()

    assert settings.app_name == "FAMO — Gestão de Projetos"
    assert settings.app_version == "0.1.0"
    assert settings.app_env == "development"
    assert settings.app_debug is False
    assert settings.log_level == "INFO"
    assert settings.api_prefix == "/api/v1"
    assert settings.is_openapi_enabled is True


def test_settings_load_from_environment_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    """Configuration must honor environment overrides and normalize values."""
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


def test_production_disables_openapi_by_default() -> None:
    """Production must not expose OpenAPI docs unless explicitly enabled."""
    settings = Settings(app_env="production", app_debug=False, openapi_enabled=None)
    assert settings.is_openapi_enabled is False


def test_production_rejects_debug_mode() -> None:
    """Production configuration must fail fast if debug is enabled."""
    with pytest.raises(ValidationError, match="APP_DEBUG"):
        Settings(app_env="production", app_debug=True)


def test_logging_redacts_secrets_and_includes_environment() -> None:
    """JSON logs must identify the environment and redact sensitive keys."""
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
