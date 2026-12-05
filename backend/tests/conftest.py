"""Shared pytest fixtures for backend API and persistence testing."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import create_app


@pytest.fixture(autouse=True)
def clear_settings_cache() -> Iterator[None]:
    """Ensure cached settings never leak between tests."""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture()
def dev_settings() -> Settings:
    """Return explicit isolated development settings (without PostgreSQL configured)."""
    return Settings(
        app_name="FAMO — Gestão de Projetos",
        app_version="0.1.0",
        app_env="development",
        app_debug=False,
        log_level="INFO",
        postgres_host=None,
        postgres_db=None,
        postgres_user=None,
        postgres_password=None,
        db_required=None,
    )


@pytest.fixture()
def dev_app(dev_settings: Settings) -> FastAPI:
    """Create a FastAPI app configured for isolated development."""
    return create_app(dev_settings)


@pytest.fixture()
def client(dev_app: FastAPI) -> Iterator[TestClient]:
    """Return an HTTPX-backed TestClient with lifespan execution."""
    with TestClient(dev_app) as test_client:
        yield test_client
