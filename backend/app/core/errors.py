"""Structured HTTP error contract and exception handlers."""

import logging
import re
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.errors")

_CORRELATION_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

_STATUS_ERROR_MAP: dict[int, tuple[str, str]] = {
    status.HTTP_400_BAD_REQUEST: ("bad_request", "O pedido enviado é inválido."),
    status.HTTP_401_UNAUTHORIZED: ("unauthorized", "Autenticação obrigatória ou sessão inválida."),
    status.HTTP_403_FORBIDDEN: ("forbidden", "Não tem permissão para executar esta ação."),
    status.HTTP_404_NOT_FOUND: ("not_found", "O recurso solicitado não foi encontrado."),
    status.HTTP_405_METHOD_NOT_ALLOWED: (
        "method_not_allowed",
        "Método HTTP não permitido para este recurso.",
    ),
    status.HTTP_409_CONFLICT: ("conflict", "Conflito com o estado atual do recurso."),
    status.HTTP_422_UNPROCESSABLE_CONTENT: (
        "validation_error",
        "Os dados enviados falharam a validação.",
    ),
    status.HTTP_429_TOO_MANY_REQUESTS: (
        "rate_limit_exceeded",
        "Limite de pedidos excedido. Tente novamente mais tarde.",
    ),
}


class ErrorBody(BaseModel):
    """Consistent structured error payload."""

    code: str
    message: str
    correlation_id: str
    details: list[dict[str, Any]] | None = None


class ErrorResponse(BaseModel):
    """Top-level error envelope."""

    error: ErrorBody


class AppError(Exception):
    """Controlled domain/application error mapped to a safe structured HTTP response."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        details: list[dict[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        self.headers = headers or {}


def resolve_correlation_id(header_value: str | None) -> str:
    """Validate incoming X-Correlation-ID or generate a safe UUID hex string."""
    if header_value and _CORRELATION_ID_PATTERN.match(header_value.strip()):
        return header_value.strip()
    return uuid4().hex


def _get_request_correlation_id(request: Request) -> str:
    correlation_id = getattr(request.state, "correlation_id", None)
    if isinstance(correlation_id, str) and correlation_id:
        return correlation_id
    return resolve_correlation_id(request.headers.get("X-Correlation-ID"))


def _build_error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    correlation_id: str,
    details: list[dict[str, Any]] | None = None,
    extra_headers: dict[str, str] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message,
            correlation_id=correlation_id,
            details=details,
        )
    )
    headers = {"X-Correlation-ID": correlation_id}
    if extra_headers:
        headers.update(extra_headers)
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(exclude_none=True),
        headers=headers,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers that never leak stack traces."""

    @app.exception_handler(AppError)
    async def _app_error_handler(
        request: Request,
        exc: AppError,
    ) -> JSONResponse:
        correlation_id = _get_request_correlation_id(request)
        return _build_error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            correlation_id=correlation_id,
            details=exc.details,
            extra_headers=exc.headers,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_exception_handler(
        request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        correlation_id = _get_request_correlation_id(request)
        default_code, default_message = _STATUS_ERROR_MAP.get(
            exc.status_code,
            ("http_error", "Não foi possível processar o pedido."),
        )
        return _build_error_response(
            status_code=exc.status_code,
            code=default_code,
            message=default_message,
            correlation_id=correlation_id,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_exception_handler(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        correlation_id = _get_request_correlation_id(request)
        safe_details = [
            {
                "location": [str(part) for part in err.get("loc", ())],
                "message": str(err.get("msg", "Valor inválido.")),
                "type": str(err.get("type", "value_error")),
            }
            for err in exc.errors()
        ]
        return _build_error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="validation_error",
            message="Os dados enviados falharam a validação.",
            correlation_id=correlation_id,
            details=safe_details,
        )

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(
        request: Request,
        exc: Exception,
    ) -> JSONResponse:
        correlation_id = _get_request_correlation_id(request)
        logger.error(
            "Erro interno não tratado: %s",
            type(exc).__name__,
            extra={
                "correlation_id": correlation_id,
                "method": request.method,
                "path": request.url.path,
                "error_code": "internal_server_error",
            },
        )
        return _build_error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="internal_server_error",
            message="Ocorreu um erro interno inesperado.",
            correlation_id=correlation_id,
        )
