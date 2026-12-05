"""API tests for startup, system endpoints, OpenAPI policy, and error handling."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_application_startup_and_root_identification(client: TestClient) -> None:
    """GET / must return service identification, version, and healthy status."""
    response = client.get("/")

    assert response.status_code == 200
    assert "X-Correlation-ID" in response.headers
    body = response.json()
    assert body == {
        "name": "FAMO — Gestão de Projetos",
        "version": "0.1.0",
        "status": "ok",
        "environment": "development",
        "api_prefix": "/api/v1",
    }


def test_health_liveness_endpoint(client: TestClient) -> None:
    """GET /health must confirm process liveness with HTTP 200."""
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_readiness_endpoint_does_not_falsely_report_postgresql(client: TestClient) -> None:
    """GET /ready must report only implemented checks and never simulate PostgreSQL."""
    response = client.get("/ready")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["checks"] == {
        "application": "ok",
        "configuration": "ok",
    }
    assert body["pending_integrations"] == {
        "database": "not_configured",
    }
    assert "database" not in body["checks"]
    assert "postgres" not in body["checks"]
    assert "postgresql" not in body["checks"]
    assert body["pending_integrations"]["database"] != "ok"


def test_openapi_endpoints_available_in_development(client: TestClient) -> None:
    """OpenAPI schema and Swagger UI must be available in development."""
    docs_response = client.get("/docs")
    schema_response = client.get("/openapi.json")

    assert docs_response.status_code == 200
    assert "text/html" in docs_response.headers["content-type"]

    assert schema_response.status_code == 200
    schema = schema_response.json()
    assert schema["info"]["title"] == "FAMO — Gestão de Projetos"
    assert schema["info"]["version"] == "0.1.0"
    assert "/" in schema["paths"]
    assert "/health" in schema["paths"]
    assert "/ready" in schema["paths"]


def test_openapi_endpoints_disabled_in_production_by_default() -> None:
    """OpenAPI docs must be disabled by default in production."""
    prod_app = create_app(Settings(app_env="production", app_debug=False))
    with TestClient(prod_app) as prod_client:
        assert prod_client.get("/docs").status_code == 404
        assert prod_client.get("/openapi.json").status_code == 404
        assert prod_client.get("/health").status_code == 200


def test_non_existent_endpoint_returns_structured_404(client: TestClient) -> None:
    """Unknown paths must return the structured JSON error envelope without stack traces."""
    response = client.get("/rota-inexistente", headers={"X-Correlation-ID": "req-test-404"})

    assert response.status_code == 404
    assert response.headers["X-Correlation-ID"] == "req-test-404"
    body = response.json()
    assert body["error"]["code"] == "not_found"
    assert body["error"]["correlation_id"] == "req-test-404"
    assert "não foi encontrado" in body["error"]["message"]
    assert "Traceback" not in response.text


def test_unhandled_exception_returns_structured_500_without_stack_trace() -> None:
    """Unexpected errors must return HTTP 500 JSON without exposing tracebacks."""
    test_app = create_app(Settings(app_env="test", app_debug=False))

    @test_app.get("/_test-boom")
    async def _boom() -> None:
        raise RuntimeError("falha interna simulada com detalhe sensível")

    with TestClient(test_app, raise_server_exceptions=False) as test_client:
        response = test_client.get("/_test-boom")

    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "internal_server_error"
    assert body["error"]["correlation_id"]
    assert "Traceback" not in response.text
    assert "detalhe sensível" not in response.text
