import httpx
from fastapi import FastAPI
from pydantic import BaseModel

from app.core.errors import NotFoundError


class Item(BaseModel):
    name: str
    quantity: int


def _add_test_routes(app: FastAPI) -> None:
    @app.post("/_test/validate")
    async def validate(item: Item) -> Item:  # pragma: no cover - exercised via HTTP
        return item

    @app.get("/_test/not-found")
    async def not_found() -> None:  # pragma: no cover
        raise NotFoundError("Document not found.")

    @app.get("/_test/boom")
    async def boom() -> None:  # pragma: no cover
        raise RuntimeError("secret internal detail: password=hunter2")


async def test_unknown_route_uses_error_envelope(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    error = response.json()["error"]
    assert error["code"] == "NOT_FOUND"
    assert error["request_id"] == response.headers["X-Request-ID"]


async def test_wrong_method_uses_error_envelope(client: httpx.AsyncClient) -> None:
    response = await client.post("/api/v1/health")

    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"


async def test_validation_error_does_not_echo_input(app: FastAPI) -> None:
    _add_test_routes(app)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.post(
            "/_test/validate", json={"name": "top-secret-value", "quantity": "many"}
        )

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["details"][0]["loc"] == ["body", "quantity"]
    assert "top-secret-value" not in response.text
    assert "many" not in response.text


async def test_app_error_uses_its_code_and_message(app: FastAPI) -> None:
    _add_test_routes(app)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/_test/not-found")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert response.json()["error"]["message"] == "Document not found."


async def test_unexpected_error_is_hidden_from_clients(app: FastAPI) -> None:
    _add_test_routes(app)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/_test/boom")

    assert response.status_code == 500
    error = response.json()["error"]
    assert error["code"] == "INTERNAL_ERROR"
    assert "hunter2" not in response.text
    assert "RuntimeError" not in response.text
    assert error["request_id"] == response.headers["X-Request-ID"]
