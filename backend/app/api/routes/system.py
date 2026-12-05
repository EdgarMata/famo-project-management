"""System identification, liveness, and real PostgreSQL readiness endpoints."""

from typing import Literal

from fastapi import APIRouter, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import Engine

from app.core.config import Settings
from app.db.engine import check_database_readiness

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
    """Status of implemented backend components."""

    application: Literal["ok"]
    configuration: Literal["ok"]
    database: Literal["ok", "unavailable", "not_configured"]


class PendingIntegrations(BaseModel):
    """Integrations not configured in isolated development/test mode."""

    database: Literal["not_configured"]


class ReadinessResponse(BaseModel):
    """Readiness probe response reflecting real database connectivity."""

    status: Literal["ready", "not_ready"]
    checks: ReadinessChecks
    pending_integrations: PendingIntegrations | None = None


def _get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def _get_db_engine(request: Request) -> Engine | None:
    return getattr(request.app.state, "db_engine", None)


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
    """Confirm exclusively that the FastAPI process is alive and serving requests."""
    return HealthResponse(status="ok")


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    response_model_exclude_none=True,
    responses={
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "model": ReadinessResponse,
            "description": "Dependência obrigatória indisponível ou não configurada.",
        }
    },
    summary="Readiness da API",
)
def get_ready(request: Request) -> JSONResponse:
    """Confirm readiness with a real read-only PostgreSQL SELECT 1 check when configured."""
    settings = _get_app_settings(request)
    engine = _get_db_engine(request)

    if engine is not None:
        is_db_ok = check_database_readiness(
            engine, timeout_seconds=settings.db_connect_timeout_seconds
        )
        if is_db_ok:
            payload = ReadinessResponse(
                status="ready",
                checks=ReadinessChecks(
                    application="ok",
                    configuration="ok",
                    database="ok",
                ),
            )
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content=payload.model_dump(exclude_none=True),
            )

        payload = ReadinessResponse(
            status="not_ready",
            checks=ReadinessChecks(
                application="ok",
                configuration="ok",
                database="unavailable",
            ),
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=payload.model_dump(exclude_none=True),
        )

    if settings.is_database_required:
        payload = ReadinessResponse(
            status="not_ready",
            checks=ReadinessChecks(
                application="ok",
                configuration="ok",
                database="not_configured",
            ),
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=payload.model_dump(exclude_none=True),
        )

    payload = ReadinessResponse(
        status="ready",
        checks=ReadinessChecks(
            application="ok",
            configuration="ok",
            database="not_configured",
        ),
        pending_integrations=PendingIntegrations(
            database="not_configured",
        ),
    )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=payload.model_dump(exclude_none=True),
    )
