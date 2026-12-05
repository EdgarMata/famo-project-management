"""Centralized, typed environment-based configuration for the backend."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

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

    @model_validator(mode="after")
    def _validate_production_safety(self) -> "Settings":
        if self.app_env == "production" and self.app_debug:
            raise ValueError(
                "O modo debug (APP_DEBUG) não pode estar ativo em ambiente de produção."
            )
        return self

    @property
    def is_openapi_enabled(self) -> bool:
        """Enable OpenAPI docs by default only in development and test environments."""
        if self.openapi_enabled is not None:
            return self.openapi_enabled
        return self.app_env in {"development", "test"}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings loaded from environment variables."""
    return Settings()
