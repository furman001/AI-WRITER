"""The /me routes: authentication, the e-mail allow-list and profile provisioning."""

from collections.abc import AsyncIterator

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI

from app.main import create_app
from tests.auth_helpers import (
    OUTSIDER_EMAIL,
    OUTSIDER_ID,
    USER_A_EMAIL,
    USER_A_ID,
    USER_B_EMAIL,
    auth_header,
    make_token,
    make_verifier,
)
from tests.conftest import make_settings


@pytest.fixture
def auth_app() -> FastAPI:
    settings = make_settings(allowed_emails=f"{USER_A_EMAIL}, {USER_B_EMAIL}")
    return create_app(settings, token_verifier=make_verifier())


@pytest_asyncio.fixture
async def auth_client(auth_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=auth_app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
    await auth_app.state.database.dispose()


async def test_missing_token_is_401(auth_client: httpx.AsyncClient) -> None:
    response = await auth_client.get("/api/v1/me")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


async def test_invalid_token_is_401(auth_client: httpx.AsyncClient) -> None:
    response = await auth_client.get("/api/v1/me", headers=auth_header("garbage"))

    assert response.status_code == 401
    assert "garbage" not in response.text


async def test_user_not_on_the_allow_list_is_403(auth_client: httpx.AsyncClient) -> None:
    token = make_token(OUTSIDER_ID, OUTSIDER_EMAIL)

    response = await auth_client.get("/api/v1/me", headers=auth_header(token))

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


async def test_unconfigured_authentication_is_503(client: httpx.AsyncClient) -> None:
    # The default test app has no Supabase configuration.
    response = await client.get("/api/v1/me", headers=auth_header(make_token()))

    assert response.status_code == 503


async def test_empty_allow_list_denies_everyone() -> None:
    app = create_app(make_settings(), token_verifier=make_verifier())
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/me", headers=auth_header(make_token()))
    await app.state.database.dispose()

    assert response.status_code == 403


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_first_request_creates_profile_with_default_settings(
    auth_client: httpx.AsyncClient,
) -> None:
    response = await auth_client.get("/api/v1/me", headers=auth_header(make_token()))

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["id"] == str(USER_A_ID)
    assert data["email"] == USER_A_EMAIL
    assert data["settings"] == {"ui_language": "en", "theme": "system", "is_customized": False}


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_settings_can_be_updated_partially(auth_client: httpx.AsyncClient) -> None:
    headers = auth_header(make_token())

    first = await auth_client.patch(
        "/api/v1/me/settings", json={"ui_language": "ur"}, headers=headers
    )
    second = await auth_client.patch("/api/v1/me/settings", json={"theme": "dark"}, headers=headers)
    me = await auth_client.get("/api/v1/me", headers=headers)

    assert first.status_code == second.status_code == 200
    assert me.json()["data"]["settings"] == {
        "ui_language": "ur",
        "theme": "dark",
        "is_customized": True,
    }


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
@pytest.mark.parametrize(
    "body",
    [
        {"ui_language": "fr"},
        {"theme": "purple"},
        {"unknown": "x"},
        {"user_id": "22222222-2222-4222-8222-222222222222"},
    ],
)
async def test_invalid_settings_are_rejected(
    auth_client: httpx.AsyncClient, body: dict[str, str]
) -> None:
    response = await auth_client.patch(
        "/api/v1/me/settings", json=body, headers=auth_header(make_token())
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
