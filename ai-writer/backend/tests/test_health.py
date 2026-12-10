import httpx
import pytest
from fastapi import FastAPI

from app.main import create_app
from tests.conftest import UNREACHABLE_DATABASE_URL, make_settings


async def test_health_returns_ok_envelope_with_request_id(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["data"] == {"status": "ok"}
    assert body["meta"]["request_id"] == response.headers["X-Request-ID"]


async def test_incoming_request_id_is_preserved(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"X-Request-ID": "abc12345-test"})

    assert response.headers["X-Request-ID"] == "abc12345-test"
    assert response.json()["meta"]["request_id"] == "abc12345-test"


async def test_invalid_request_id_is_replaced(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"X-Request-ID": "bad id\twith spaces"})

    assert response.headers["X-Request-ID"] != "bad id\twith spaces"
    assert len(response.headers["X-Request-ID"]) == 32


async def test_ready_reports_unavailable_when_database_is_down() -> None:
    app: FastAPI = create_app(make_settings(database_url=UNREACHABLE_DATABASE_URL))
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/ready")
    await app.state.database.dispose()

    assert response.status_code == 503
    error = response.json()["error"]
    assert error["code"] == "SERVICE_UNAVAILABLE"
    assert error["details"] == [{"check": "database", "status": "unavailable"}]
    # Connection details must never leak into the response.
    assert "127.0.0.1" not in response.text
    assert "test:test" not in response.text


@pytest.mark.db
@pytest.mark.usefixtures("requires_db")
async def test_ready_succeeds_with_database(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/ready")

    assert response.status_code == 200
    assert response.json()["data"] == {"status": "ready", "checks": {"database": "ok"}}
