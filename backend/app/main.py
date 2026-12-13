"""FastAPI application factory and ASGI entrypoint."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging
import time

from fastapi import FastAPI, Request, Response

from app.api.routes import system_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers, resolve_correlation_id
from app.core.logging import configure_logging
from app.db.engine import create_db_engine
from app.db.session import create_session_factory
from app.modules.catalog.router import router as catalog_router
from app.modules.lacoste.pilot import router as pilot_router
from app.modules.lacoste.router import router as lacoste_router
from app.modules.lacoste.routing_admin import router as routing_router
from app.modules.identity.admin import router as admin_router
from app.modules.identity.invitations import router as invitations_router
from app.modules.identity.password import PasswordService
from app.modules.identity.rate_limit import LoginRateLimiter
from app.modules.identity.router import router as auth_router

logger = logging.getLogger("app.http")


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure a FastAPI instance with optional PostgreSQL engine."""
    resolved_settings = settings or get_settings()
    configure_logging(resolved_settings)

    db_engine = create_db_engine(resolved_settings)
    session_factory = create_session_factory(db_engine) if db_engine is not None else None

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "Backend iniciado e pronto a receber pedidos (persistência=%s).",
            "configurada" if db_engine is not None else "não_configurada",
        )
        try:
            yield
        finally:
            if db_engine is not None:
                db_engine.dispose()
            logger.info("Backend a encerrar de forma controlada.")

    docs_url = "/docs" if resolved_settings.is_openapi_enabled else None
    openapi_url = "/openapi.json" if resolved_settings.is_openapi_enabled else None

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        debug=resolved_settings.app_debug,
        docs_url=docs_url,
        redoc_url=None,
        openapi_url=openapi_url,
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.db_engine = db_engine
    application.state.session_factory = session_factory
    application.state.password_service = PasswordService(resolved_settings)
    application.state.login_rate_limiter = LoginRateLimiter(
        window_seconds=resolved_settings.auth_rate_limit_window_seconds,
        max_account_attempts=resolved_settings.auth_rate_limit_account_attempts,
        max_ip_attempts=resolved_settings.auth_rate_limit_ip_attempts,
    )

    @application.middleware("http")
    async def correlation_and_logging_middleware(
        request: Request,
        call_next,
    ) -> Response:
        correlation_id = resolve_correlation_id(request.headers.get("X-Correlation-ID"))
        request.state.correlation_id = correlation_id
        started_at = time.perf_counter()

        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        response.headers["X-Correlation-ID"] = correlation_id

        logger.info(
            "Pedido HTTP concluído",
            extra={
                "correlation_id": correlation_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response

    register_exception_handlers(application)
    application.include_router(system_router)
    application.include_router(auth_router, prefix=resolved_settings.api_prefix)
    application.include_router(admin_router, prefix=resolved_settings.api_prefix)
    application.include_router(invitations_router, prefix=resolved_settings.api_prefix)
    application.include_router(catalog_router, prefix=resolved_settings.api_prefix)
    application.include_router(routing_router, prefix=resolved_settings.api_prefix)
    application.include_router(pilot_router, prefix=resolved_settings.api_prefix)
    application.include_router(lacoste_router, prefix=resolved_settings.api_prefix)
    return application


app = create_app()
