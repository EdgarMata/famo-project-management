"""System identification, liveness, and readiness endpoints."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.core.config import Settings

router = APIRouter(tags=["Sistema"])


class RootResponse(BaseModel):
    """Service identification payload."""

    name: str
    version: str
    status: Literal["ok"]
    environment: str
    api_prefix: str


class HealthResponse(BaseModel):
    """Liveness probe response."""

    status: Literal["ok"]


class ReadinessChecks(BaseModel):
    """Status of currently implemented backend components."""

    application: Literal["ok"]
    configuration: Literal["ok"]


class PendingIntegrations(BaseModel):
    """Integrations intentionally not yet configured at this foundation stage."""

    database: Literal["not_configured"]


class ReadinessResponse(BaseModel):
    """Readiness probe response reflecting only implemented dependencies."""

    status: Literal["ready"]
    checks: ReadinessChecks
    pending_integrations: PendingIntegrations


def _get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


@router.get("/", response_model=RootResponse, summary="Identificação do serviço")
async def get_root(request: Request) -> RootResponse:
    """Return service name, version, and operational status."""
    settings = _get_app_settings(request)
    return RootResponse(
        name=settings.app_name,
        version=settings.app_version,
        status="ok",
        environment=settings.app_env,
        api_prefix=settings.api_prefix,
    )


@router.get("/health", response_model=HealthResponse, summary="Liveness da API")
async def get_health() -> HealthResponse:
    """Confirm that the FastAPI process is alive and serving requests."""
    return HealthResponse(status="ok")


@router.get("/ready", response_model=ReadinessResponse, summary="Readiness da API")
async def get_ready() -> ReadinessResponse:
    """Confirm readiness of implemented dependencies without simulating PostgreSQL."""
    return ReadinessResponse(
        status="ready",
        checks=ReadinessChecks(
            application="ok",
            configuration="ok",
        ),
        pending_integrations=PendingIntegrations(
            database="not_configured",
        ),
    )
