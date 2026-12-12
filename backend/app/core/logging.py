"""Structured JSON logging with environment context and secret redaction."""

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

from app.core.config import Settings

_SENSITIVE_FIELD_MARKERS = (
    "password",
    "passwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "api_key",
    "apikey",
    "credential",
    "private_key",
    "hash",
    "digest",
)

_SAFE_EXTRA_FIELDS = (
    "correlation_id",
    "method",
    "path",
    "status_code",
    "duration_ms",
    "error_code",
    "event",
    "user_id",
    "session_id",
    "client_ip",
    "reason",
)


def sanitize_log_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Redact any keys whose names indicate sensitive credentials or secrets."""
    sanitized: dict[str, Any] = {}
    for key, value in payload.items():
        lowered = key.lower()
        if any(marker in lowered for marker in _SENSITIVE_FIELD_MARKERS):
            sanitized[key] = "[REDACTED]"
        elif isinstance(value, dict):
            sanitized[key] = sanitize_log_payload(value)
        else:
            sanitized[key] = value
    return sanitized


class JsonLogFormatter(logging.Formatter):
    """Emit compact structured JSON logs in UTC without leaking secrets."""

    def __init__(self, settings: Settings) -> None:
        super().__init__()
        self._service = settings.app_name
        self._version = settings.app_version
        self._environment = settings.app_env

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "service": self._service,
            "version": self._version,
            "environment": self._environment,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for field in _SAFE_EXTRA_FIELDS:
            value = getattr(record, field, None)
            if value is not None:
                entry[field] = value

        extra_context = getattr(record, "context", None)
        if isinstance(extra_context, dict):
            entry["context"] = sanitize_log_payload(extra_context)

        return json.dumps(sanitize_log_payload(entry), ensure_ascii=False)


def configure_logging(settings: Settings) -> None:
    """Configure application and Uvicorn loggers consistently."""
    level = getattr(logging, settings.log_level, logging.INFO)
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonLogFormatter(settings))

    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.setLevel(level)
    root_logger.addHandler(handler)

    for uvicorn_logger_name in ("uvicorn", "uvicorn.error"):
        uvicorn_logger = logging.getLogger(uvicorn_logger_name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.setLevel(level)
        uvicorn_logger.propagate = True

    # Request logging is emitted by the application middleware with correlation_id.
    access_logger = logging.getLogger("uvicorn.access")
    access_logger.handlers.clear()
    access_logger.propagate = False
    access_logger.disabled = True
