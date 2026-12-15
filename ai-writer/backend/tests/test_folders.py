"""Folders: flat folders per user, and moving documents in and out of them."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI

from app.main import create_app
from tests.auth_helpers import USER_A_EMAIL, USER_A_ID, auth_header, make_token, make_verifier
from tests.conftest import make_settings

HEADERS = auth_header(make_token(USER_A_ID, USER_A_EMAIL))

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("clean_identity_tables")]


@pytest_asyncio.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    app: FastAPI = create_app(
        make_settings(allowed_emails=USER_A_EMAIL), token_verifier=make_verifier()
    )
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
    await app.state.database.dispose()


async def folder(http: httpx.AsyncClient, name: str = "Work") -> dict[str, Any]:
    response = await http.post("/api/v1/folders", json={"name": name}, headers=HEADERS)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def document(http: httpx.AsyncClient, title: str = "Doc", **body: Any) -> dict[str, Any]:
    response = await http.post("/api/v1/documents", json={"title": title, **body}, headers=HEADERS)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def titles(http: httpx.AsyncClient, query: str) -> list[str]:
    response = await http.get(f"/api/v1/documents{query}", headers=HEADERS)
    assert response.status_code == 200
    return [item["title"] for item in response.json()["data"]]


async def test_requires_authentication(http: httpx.AsyncClient) -> None:
    assert (await http.get("/api/v1/folders")).status_code == 401


async def test_create_list_rename_delete(http: httpx.AsyncClient) -> None:
    work = await folder(http, "  Work  ")
    await folder(http, "archive")

    listed = await http.get("/api/v1/folders", headers=HEADERS)
    renamed = await http.patch(
        f"/api/v1/folders/{work['id']}", json={"name": "Office"}, headers=HEADERS
    )

    assert work["name"] == "Work"
    assert [f["name"] for f in listed.json()["data"]] == ["archive", "Work"]  # A-Z, no case
    assert renamed.json()["data"]["name"] == "Office"
    deleted = await http.delete(f"/api/v1/folders/{work['id']}", headers=HEADERS)
    assert deleted.status_code == 200
    names = [f["name"] for f in (await http.get("/api/v1/folders", headers=HEADERS)).json()["data"]]
    assert names == ["archive"]


@pytest.mark.parametrize("name", ["", "   ", "x" * 101])
async def test_invalid_names_are_rejected(http: httpx.AsyncClient, name: str) -> None:
    response = await http.post("/api/v1/folders", json={"name": name}, headers=HEADERS)

    assert response.status_code == 422


async def test_unknown_fields_are_rejected(http: httpx.AsyncClient) -> None:
    response = await http.post(
        "/api/v1/folders", json={"name": "x", "owner_id": "y"}, headers=HEADERS
    )

    assert response.status_code == 422


async def test_names_must_be_unique_ignoring_case(http: httpx.AsyncClient) -> None:
    first = await folder(http, "Work")
    second = await folder(http, "Home")

    duplicate = await http.post("/api/v1/folders", json={"name": "WORK"}, headers=HEADERS)
    clash = await http.patch(
        f"/api/v1/folders/{second['id']}", json={"name": "work"}, headers=HEADERS
    )
    same = await http.patch(
        f"/api/v1/folders/{first['id']}", json={"name": "WORK"}, headers=HEADERS
    )  # changing only the case of its own name is fine

    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "CONFLICT"
    assert clash.status_code == 409
    assert same.status_code == 200


async def test_unknown_folder_is_404(http: httpx.AsyncClient) -> None:
    missing = "00000000-0000-4000-8000-000000000000"

    assert (
        await http.patch(f"/api/v1/folders/{missing}", json={"name": "x"}, headers=HEADERS)
    ).status_code == 404
    assert (await http.delete(f"/api/v1/folders/{missing}", headers=HEADERS)).status_code == 404


async def test_move_a_document_into_and_out_of_a_folder(http: httpx.AsyncClient) -> None:
    work = await folder(http)
    doc = await document(http, "Report")

    moved = await http.put(
        f"/api/v1/documents/{doc['id']}/folder", json={"folder_id": work["id"]}, headers=HEADERS
    )
    assert moved.status_code == 200
    assert moved.json()["data"]["folder_id"] == work["id"]
    assert moved.json()["data"]["revision"] == doc["revision"]  # moving is not an edit
    assert await titles(http, f"?folder_id={work['id']}") == ["Report"]
    assert await titles(http, "?unfiled=true") == []

    out = await http.put(
        f"/api/v1/documents/{doc['id']}/folder", json={"folder_id": None}, headers=HEADERS
    )
    assert out.json()["data"]["folder_id"] is None
    assert await titles(http, f"?folder_id={work['id']}") == []
    assert await titles(http, "?unfiled=true") == ["Report"]


async def test_moving_does_not_change_last_edited_order(http: httpx.AsyncClient) -> None:
    work = await folder(http)
    older = await document(http, "Older")
    await document(http, "Newer")

    await http.put(
        f"/api/v1/documents/{older['id']}/folder", json={"folder_id": work["id"]}, headers=HEADERS
    )

    assert await titles(http, "") == ["Newer", "Older"]


async def test_create_a_document_directly_in_a_folder(http: httpx.AsyncClient) -> None:
    work = await folder(http)

    created = await document(http, "Inside", folder_id=work["id"])

    assert created["folder_id"] == work["id"]
    assert await titles(http, f"?folder_id={work['id']}") == ["Inside"]


async def test_folder_filter_combines_with_search_and_trash(http: httpx.AsyncClient) -> None:
    work = await folder(http)
    await document(http, "Budget work", folder_id=work["id"])
    await document(http, "Budget home")

    assert await titles(http, f"?folder_id={work['id']}&q=budget") == ["Budget work"]
    assert await titles(http, "?unfiled=true&q=budget") == ["Budget home"]


async def test_deleting_a_folder_keeps_its_documents_unfiled(http: httpx.AsyncClient) -> None:
    work = await folder(http)
    doc = await document(http, "Keep me", folder_id=work["id"])

    await http.delete(f"/api/v1/folders/{work['id']}", headers=HEADERS)

    opened = (await http.get(f"/api/v1/documents/{doc['id']}", headers=HEADERS)).json()["data"]
    assert opened["folder_id"] is None
    assert opened["title"] == "Keep me"
    assert await titles(http, "?unfiled=true") == ["Keep me"]


async def test_moving_into_a_missing_folder_is_404(http: httpx.AsyncClient) -> None:
    doc = await document(http)
    missing = "00000000-0000-4000-8000-000000000000"

    moved = await http.put(
        f"/api/v1/documents/{doc['id']}/folder", json={"folder_id": missing}, headers=HEADERS
    )
    created = await http.post("/api/v1/documents", json={"folder_id": missing}, headers=HEADERS)

    assert moved.status_code == 404
    assert created.status_code == 404
    assert (await http.get(f"/api/v1/documents/{doc['id']}", headers=HEADERS)).json()["data"][
        "folder_id"
    ] is None


async def test_duplicate_stays_in_the_same_folder(http: httpx.AsyncClient) -> None:
    work = await folder(http)
    doc = await document(http, "Original", folder_id=work["id"])

    copy = await http.post(f"/api/v1/documents/{doc['id']}/duplicate", headers=HEADERS)

    assert copy.json()["data"]["folder_id"] == work["id"]


async def test_move_body_must_name_the_folder_explicitly(http: httpx.AsyncClient) -> None:
    doc = await document(http)

    empty = await http.put(f"/api/v1/documents/{doc['id']}/folder", json={}, headers=HEADERS)
    extra = await http.put(
        f"/api/v1/documents/{doc['id']}/folder",
        json={"folder_id": None, "owner_id": "x"},
        headers=HEADERS,
    )

    assert empty.status_code == 422
    assert extra.status_code == 422
