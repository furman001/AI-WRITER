"""Cross-user isolation: user B can never read or change user A's data.

Rule (docs/security.md): every ``user_scoped`` route in ``tests/route_policy.py`` must be listed
in ``COVERED_ROUTES`` below AND exercised by a test in this file. ``test_route_policy.py`` fails
when a user-scoped route is missing from the list.
"""

from collections.abc import AsyncIterator

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import text

from app.main import create_app
from tests.auth_helpers import (
    USER_A_EMAIL,
    USER_A_ID,
    USER_B_EMAIL,
    USER_B_ID,
    auth_header,
    make_token,
    make_verifier,
)
from tests.conftest import make_settings

COVERED_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/v1/me"),
    ("PATCH", "/api/v1/me/settings"),
}

TOKEN_A = auth_header(make_token(USER_A_ID, USER_A_EMAIL))
TOKEN_B = auth_header(make_token(USER_B_ID, USER_B_EMAIL))


@pytest_asyncio.fixture
async def app() -> AsyncIterator[FastAPI]:
    settings = make_settings(allowed_emails=f"{USER_A_EMAIL},{USER_B_EMAIL}")
    application = create_app(settings, token_verifier=make_verifier())
    yield application
    await application.state.database.dispose()


@pytest_asyncio.fixture
async def http(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


pytestmark = [pytest.mark.db, pytest.mark.usefixtures("clean_identity_tables")]


async def test_each_user_gets_their_own_profile(http: httpx.AsyncClient) -> None:
    me_a = (await http.get("/api/v1/me", headers=TOKEN_A)).json()["data"]
    me_b = (await http.get("/api/v1/me", headers=TOKEN_B)).json()["data"]

    assert me_a["id"] == str(USER_A_ID)
    assert me_b["id"] == str(USER_B_ID)
    assert me_a["email"] == USER_A_EMAIL
    assert me_b["email"] == USER_B_EMAIL


async def test_changing_my_settings_never_changes_another_users(http: httpx.AsyncClient) -> None:
    await http.get("/api/v1/me", headers=TOKEN_B)  # provision B with defaults

    response = await http.patch(
        "/api/v1/me/settings", json={"ui_language": "ur", "theme": "dark"}, headers=TOKEN_A
    )
    me_b = (await http.get("/api/v1/me", headers=TOKEN_B)).json()["data"]

    assert response.status_code == 200
    assert response.json()["data"]["id"] == str(USER_A_ID)
    assert me_b["settings"] == {"ui_language": "en", "theme": "system", "is_customized": False}


async def test_identity_cannot_be_chosen_by_the_request(http: httpx.AsyncClient) -> None:
    """Naming another user in the body, query or path has no effect: only the token counts."""
    await http.patch("/api/v1/me/settings", json={"theme": "light"}, headers=TOKEN_B)

    in_body = await http.patch(
        "/api/v1/me/settings", json={"user_id": str(USER_B_ID), "theme": "dark"}, headers=TOKEN_A
    )
    in_query = await http.patch(
        f"/api/v1/me/settings?user_id={USER_B_ID}", json={"theme": "dark"}, headers=TOKEN_A
    )
    me_b = (await http.get(f"/api/v1/me?user_id={USER_B_ID}", headers=TOKEN_A)).json()["data"]
    me_b_real = (await http.get("/api/v1/me", headers=TOKEN_B)).json()["data"]

    assert in_body.status_code == 422  # unknown field is rejected
    assert in_query.json()["data"]["id"] == str(USER_A_ID)
    assert me_b["id"] == str(USER_A_ID)
    assert me_b_real["settings"]["theme"] == "light"  # B is untouched


async def test_database_holds_separate_rows_per_user(http: httpx.AsyncClient, app: FastAPI) -> None:
    await http.get("/api/v1/me", headers=TOKEN_A)
    await http.get("/api/v1/me", headers=TOKEN_B)

    async with app.state.database.session_factory() as session:
        profiles = (await session.execute(text("SELECT count(*) FROM profiles"))).scalar_one()
        settings = (await session.execute(text("SELECT count(*) FROM user_settings"))).scalar_one()

    assert profiles == settings == 2


def test_covered_routes_are_the_only_user_scoped_routes() -> None:
    from tests.route_policy import ROUTE_POLICY

    user_scoped = {route for route, policy in ROUTE_POLICY.items() if policy == "user_scoped"}

    assert user_scoped == COVERED_ROUTES
