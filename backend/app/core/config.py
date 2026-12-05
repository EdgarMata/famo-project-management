"""Centralized, typed environment-based configuration for the backend."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

AppEnvironment = Literal["development", "test", "staging", "production"]
LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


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
    db_required: bool | None = Field(default=None)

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

    @field_validator("postgres_password", mode="before")
    @classmethod
    def _normalize_optional_db_password(cls, value: object) -> object:
        if isinstance(value, str) and value == "":
            return None
        return value

    @model_validator(mode="after")
    def _validate_invariants(self) -> "Settings":
        if self.app_env == "production" and self.app_debug:
            raise ValueError(
                "O modo debug (APP_DEBUG) não pode estar ativo em ambiente de produção."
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
