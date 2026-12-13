"""Centralized, typed environment-based configuration for the backend."""

from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

AppEnvironment = Literal["development", "test", "staging", "production"]
LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]
CookieSameSite = Literal["lax", "strict"]

_DEFAULT_DEV_TRUSTED_ORIGINS: tuple[str, ...] = (
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://testserver",
)


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=None,
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = Field(default="FAMO — Gestão de Projetos")
    app_version: str = Field(default="0.1.0")
    app_env: AppEnvironment = Field(default="development")
    app_debug: bool = Field(default=False)
    log_level: LogLevel = Field(default="INFO")
    api_prefix: str = Field(default="/api/v1")
    api_host: str = Field(default="0.0.0.0")
    api_port: int = Field(default=8000, ge=1, le=65535)
    openapi_enabled: bool | None = Field(default=None)

    # PostgreSQL persistence settings (optional in isolated dev/test; required in staging/prod)
    postgres_host: str | None = Field(default=None)
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str | None = Field(default=None)
    postgres_user: str | None = Field(default=None)
    postgres_password: SecretStr | None = Field(default=None)
    db_connect_timeout_seconds: int = Field(default=3, ge=1, le=60)
    db_pool_size: int = Field(default=5, ge=1, le=100)
    db_max_overflow: int = Field(default=10, ge=0, le=100)
    db_pool_timeout_seconds: int = Field(default=5, ge=1, le=60)
    db_pool_recycle_seconds: int = Field(default=1800, ge=60, le=86400)
    document_storage_path: str = "/var/lib/famo/documents"
    db_required: bool | None = Field(default=None)

    # Authentication, sessions, cookies, CSRF, password policy, and login rate limiting (FAM-013A)
    session_cookie_name: str = Field(default="famo_session", min_length=1, max_length=64)
    csrf_cookie_name: str = Field(default="famo_csrf", min_length=1, max_length=64)
    session_ttl_minutes: int = Field(default=480, ge=5, le=43200)
    session_idle_timeout_minutes: int = Field(default=60, ge=1, le=43200)
    session_touch_interval_seconds: int = Field(default=60, ge=0, le=3600)
    auth_cookie_secure: bool | None = Field(default=None)
    auth_cookie_samesite: CookieSameSite = Field(default="lax")
    auth_cookie_path: str = Field(default="/", min_length=1, max_length=128)
    auth_trusted_origins: str = Field(default="")
    auth_password_min_length: int = Field(default=12, ge=12, le=64)
    auth_password_max_length: int = Field(default=128, ge=64, le=1024)
    auth_argon2_time_cost: int = Field(default=3, ge=2, le=10)
    auth_argon2_memory_cost: int = Field(default=65536, ge=19456, le=524288)
    auth_argon2_parallelism: int = Field(default=2, ge=1, le=8)
    auth_rate_limit_window_seconds: int = Field(default=300, ge=10, le=3600)
    auth_rate_limit_account_attempts: int = Field(default=5, ge=1, le=100)
    auth_rate_limit_ip_attempts: int = Field(default=20, ge=1, le=500)

    invite_mail_mode: Literal["disabled", "capture", "smtp"] = "disabled"
    invite_public_url: str | None = None
    smtp_host: str = "smtp.hostinger.com"
    smtp_port: int = Field(default=465, ge=1, le=65535)
    smtp_username: str = "convites@famo.live"
    smtp_password: SecretStr | None = None

    @field_validator("app_env", mode="before")
    @classmethod
    def _normalize_app_env(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("log_level", mode="before")
    @classmethod
    def _normalize_log_level(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().upper()
        return value

    @field_validator("api_prefix", mode="before")
    @classmethod
    def _normalize_api_prefix(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            if not cleaned:
                return "/api/v1"
            if not cleaned.startswith("/"):
                cleaned = f"/{cleaned}"
            if len(cleaned) > 1:
                cleaned = cleaned.rstrip("/")
            return cleaned
        return value

    @field_validator("postgres_host", "postgres_db", "postgres_user", mode="before")
    @classmethod
    def _normalize_optional_db_str(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned if cleaned else None
        return value

    @field_validator("auth_cookie_samesite", mode="before")
    @classmethod
    def _normalize_cookie_samesite(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("auth_cookie_path", mode="before")
    @classmethod
    def _normalize_cookie_path(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            if not cleaned.startswith("/"):
                raise ValueError("AUTH_COOKIE_PATH deve começar por '/'.")
            return cleaned
        return value

    @field_validator("postgres_password", mode="before")
    @classmethod
    def _normalize_optional_db_password(cls, value: object) -> object:
        if isinstance(value, str) and value == "":
            return None
        return value

    @model_validator(mode="after")
    def _validate_invariants(self) -> "Settings":
        if self.invite_public_url is not None:
            url = urlsplit(self.invite_public_url)
            schemes = {"https"} if self.app_env in {"staging", "production"} else {"http", "https"}
            if (url.scheme not in schemes or not url.hostname or url.username is not None
                    or url.path not in ("", "/") or url.query or url.fragment):
                raise ValueError("INVITE_PUBLIC_URL deve ser uma origem pública válida.")
        if self.invite_mail_mode == "capture" and self.app_env not in {"development", "test"}:
            raise ValueError("A captura SMTP só pode ser usada em desenvolvimento ou teste.")
        if self.invite_mail_mode == "smtp" and (
            self.smtp_host != "smtp.hostinger.com" or self.smtp_port != 465
            or not self.smtp_username or self.smtp_username.rpartition("@")[2].lower() != "famo.live"
            or not self.smtp_username.rpartition("@")[0]
            or any(ch.isspace() for ch in self.smtp_username)
            or not self.smtp_password or not self.smtp_password.get_secret_value()
        ):
            raise ValueError("Configure uma caixa famo.live autenticada para SMTP Hostinger na porta 465.")
        if self.app_env == "production" and self.app_debug:
            raise ValueError(
                "O modo debug (APP_DEBUG) não pode estar ativo em ambiente de produção."
            )

        if self.app_env in {"staging", "production"} and self.auth_cookie_secure is False:
            raise ValueError(
                "AUTH_COOKIE_SECURE=false não é permitido em ambientes staging ou production."
            )

        if self.session_idle_timeout_minutes > self.session_ttl_minutes:
            raise ValueError(
                "SESSION_IDLE_TIMEOUT_MINUTES não pode exceder SESSION_TTL_MINUTES."
            )

        if self.auth_password_min_length > self.auth_password_max_length:
            raise ValueError(
                "AUTH_PASSWORD_MIN_LENGTH não pode exceder AUTH_PASSWORD_MAX_LENGTH."
            )

        if self.session_cookie_name == self.csrf_cookie_name:
            raise ValueError(
                "SESSION_COOKIE_NAME e CSRF_COOKIE_NAME devem ser distintos."
            )

        db_fields = (
            self.postgres_host,
            self.postgres_db,
            self.postgres_user,
            self.postgres_password,
        )
        configured_count = sum(field is not None for field in db_fields)
        if 0 < configured_count < len(db_fields):
            raise ValueError(
                "Configuração PostgreSQL incompleta: defina POSTGRES_HOST, "
                "POSTGRES_DB, POSTGRES_USER e POSTGRES_PASSWORD em conjunto."
            )
        return self

    @property
    def invitation_origin(self) -> str:
        if self.invite_public_url:
            return self.invite_public_url.rstrip("/")
        if self.app_env in {"production", "staging"}:
            return "https://projects.famo.live"
        return "http://127.0.0.1:5173"

    @property
    def is_auth_cookie_secure(self) -> bool:
        """Require Secure cookies in staging/production; allow HTTP only in dev/test."""
        if self.app_env in {"staging", "production"}:
            return True
        if self.auth_cookie_secure is not None:
            return self.auth_cookie_secure
        return False

    @property
    def trusted_origins(self) -> tuple[str, ...]:
        """Return normalized trusted origins for CSRF Origin/Referer checks."""
        configured = tuple(
            origin.strip().rstrip("/")
            for origin in self.auth_trusted_origins.split(",")
            if origin.strip()
        )
        if configured:
            return configured
        if self.app_env in {"development", "test"}:
            return _DEFAULT_DEV_TRUSTED_ORIGINS
        return ()

    @property
    def is_openapi_enabled(self) -> bool:
        """Enable OpenAPI docs by default only in development and test environments."""
        if self.openapi_enabled is not None:
            return self.openapi_enabled
        return self.app_env in {"development", "test"}

    @property
    def is_database_configured(self) -> bool:
        """Return True when all required PostgreSQL connection fields are provided."""
        return (
            self.postgres_host is not None
            and self.postgres_db is not None
            and self.postgres_user is not None
            and self.postgres_password is not None
        )

    @property
    def is_database_required(self) -> bool:
        """Require persistence by default in staging and production environments."""
        if self.db_required is not None:
            return self.db_required
        return self.app_env in {"staging", "production"}

    def build_sqlalchemy_url(self) -> URL:
        """Build a safe SQLAlchemy URL supporting special characters in credentials."""
        if not self.is_database_configured or self.postgres_password is None:
            raise ValueError("Configuração PostgreSQL não definida.")
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings loaded from environment variables."""
    return Settings()
