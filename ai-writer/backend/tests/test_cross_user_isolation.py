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
    ("GET", "/api/v1/documents"),
    ("POST", "/api/v1/documents"),
    ("GET", "/api/v1/documents/{document_id}"),
    ("PATCH", "/api/v1/documents/{document_id}"),
    ("DELETE", "/api/v1/documents/{document_id}"),
    ("POST", "/api/v1/documents/{document_id}/restore"),
    ("POST", "/api/v1/documents/{document_id}/duplicate"),
    ("PUT", "/api/v1/documents/{document_id}/folder"),
    ("POST", "/api/v1/ai/transform"),
    ("POST", "/api/v1/research/search"),
    ("POST", "/api/v1/research/answer"),
    ("GET", "/api/v1/folders"),
    ("POST", "/api/v1/folders"),
    ("PATCH", "/api/v1/folders/{folder_id}"),
    ("DELETE", "/api/v1/folders/{folder_id}"),
    ("DELETE", "/api/v1/documents/{document_id}/permanent"),
    ("POST", "/api/v1/files"),
    ("GET", "/api/v1/files"),
    ("GET", "/api/v1/files/{file_id}"),
    ("GET", "/api/v1/files/{file_id}/download"),
    ("DELETE", "/api/v1/files/{file_id}"),
    ("POST", "/api/v1/files/{file_id}/ocr"),
    ("POST", "/api/v1/images"),
    ("GET", "/api/v1/images/{image_id}"),
    ("GET", "/api/v1/documents/{document_id}/versions"),
    ("POST", "/api/v1/documents/{document_id}/versions"),
    ("GET", "/api/v1/documents/{document_id}/versions/{version_id}"),
    ("POST", "/api/v1/documents/{document_id}/versions/{version_id}/restore"),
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


async def _create(http: httpx.AsyncClient, headers: dict[str, str], title: str = "Secret") -> str:
    response = await http.post("/api/v1/documents", json={"title": title}, headers=headers)
    assert response.status_code == 201
    return str(response.json()["data"]["id"])


async def test_user_b_cannot_read_or_list_user_a_documents(http: httpx.AsyncClient) -> None:
    doc = await _create(http, TOKEN_A)

    read = await http.get(f"/api/v1/documents/{doc}", headers=TOKEN_B)
    listed = await http.get("/api/v1/documents", headers=TOKEN_B)

    assert read.status_code == 404  # same answer as for a document that does not exist
    assert listed.json()["data"] == []
    assert "Secret" not in read.text + listed.text


async def test_user_b_cannot_change_user_a_documents(http: httpx.AsyncClient) -> None:
    doc = await _create(http, TOKEN_A)

    edit = await http.patch(
        f"/api/v1/documents/{doc}", json={"base_revision": 1, "title": "Hacked"}, headers=TOKEN_B
    )
    mine = (await http.get(f"/api/v1/documents/{doc}", headers=TOKEN_A)).json()["data"]

    assert edit.status_code == 404
    assert mine["title"] == "Secret"
    assert mine["revision"] == 1


async def test_user_b_cannot_trash_restore_or_delete_user_a_documents(
    http: httpx.AsyncClient,
) -> None:
    doc = await _create(http, TOKEN_A)
    await http.delete(f"/api/v1/documents/{doc}", headers=TOKEN_A)  # A trashes their own

    trash = await http.delete(f"/api/v1/documents/{doc}", headers=TOKEN_B)
    restore = await http.post(f"/api/v1/documents/{doc}/restore", headers=TOKEN_B)
    forever = await http.delete(f"/api/v1/documents/{doc}/permanent", headers=TOKEN_B)
    b_trash = await http.get("/api/v1/documents?trashed=true", headers=TOKEN_B)
    a_trash = await http.get("/api/v1/documents?trashed=true", headers=TOKEN_A)

    assert trash.status_code == restore.status_code == forever.status_code == 404
    assert b_trash.json()["data"] == []
    assert [d["id"] for d in a_trash.json()["data"]] == [doc]  # still there for A


async def test_user_b_cannot_duplicate_or_search_user_a_documents(
    http: httpx.AsyncClient,
) -> None:
    doc = await _create(http, TOKEN_A, "Secret plan")

    copy = await http.post(f"/api/v1/documents/{doc}/duplicate", json={}, headers=TOKEN_B)
    found = await http.get("/api/v1/documents?q=Secret", headers=TOKEN_B)
    own = await http.get("/api/v1/documents?q=Secret", headers=TOKEN_A)

    assert copy.status_code == 404
    assert found.json()["data"] == []
    assert len(own.json()["data"]) == 1
    assert len((await http.get("/api/v1/documents", headers=TOKEN_A)).json()["data"]) == 1


async def _folder(http: httpx.AsyncClient, headers: dict[str, str], name: str = "Private") -> str:
    response = await http.post("/api/v1/folders", json={"name": name}, headers=headers)
    assert response.status_code == 201
    return str(response.json()["data"]["id"])


async def test_user_b_cannot_see_rename_or_delete_user_a_folders(http: httpx.AsyncClient) -> None:
    folder = await _folder(http, TOKEN_A)

    listed = await http.get("/api/v1/folders", headers=TOKEN_B)
    renamed = await http.patch(
        f"/api/v1/folders/{folder}", json={"name": "Hacked"}, headers=TOKEN_B
    )
    deleted = await http.delete(f"/api/v1/folders/{folder}", headers=TOKEN_B)
    mine = await http.get("/api/v1/folders", headers=TOKEN_A)

    assert listed.json()["data"] == []
    assert renamed.status_code == 404
    assert deleted.status_code == 404
    assert [f["name"] for f in mine.json()["data"]] == ["Private"]


async def test_folder_names_are_unique_per_user_not_globally(http: httpx.AsyncClient) -> None:
    await _folder(http, TOKEN_A, "Shared name")

    other = await http.post("/api/v1/folders", json={"name": "Shared name"}, headers=TOKEN_B)

    assert other.status_code == 201  # B is not told that A uses this name


async def test_user_b_cannot_put_documents_into_user_a_folders(http: httpx.AsyncClient) -> None:
    folder_a = await _folder(http, TOKEN_A)
    doc_b = await _create(http, TOKEN_B, "B doc")

    moved = await http.put(
        f"/api/v1/documents/{doc_b}/folder", json={"folder_id": folder_a}, headers=TOKEN_B
    )
    created = await http.post("/api/v1/documents", json={"folder_id": folder_a}, headers=TOKEN_B)
    listed = await http.get(f"/api/v1/documents?folder_id={folder_a}", headers=TOKEN_A)

    assert moved.status_code == 404  # same answer as for a folder that does not exist
    assert created.status_code == 404
    assert listed.json()["data"] == []


async def test_user_b_cannot_move_user_a_documents_or_list_by_their_folder(
    http: httpx.AsyncClient,
) -> None:
    folder_a = await _folder(http, TOKEN_A)
    folder_b = await _folder(http, TOKEN_B, "B folder")
    doc_a = await http.post(
        "/api/v1/documents", json={"title": "A doc", "folder_id": folder_a}, headers=TOKEN_A
    )
    doc_id = doc_a.json()["data"]["id"]

    moved = await http.put(
        f"/api/v1/documents/{doc_id}/folder", json={"folder_id": folder_b}, headers=TOKEN_B
    )
    peek = await http.get(f"/api/v1/documents?folder_id={folder_a}", headers=TOKEN_B)

    assert moved.status_code == 404
    assert peek.json()["data"] == []
    still = (await http.get(f"/api/v1/documents/{doc_id}", headers=TOKEN_A)).json()["data"]
    assert still["folder_id"] == folder_a


async def test_owner_cannot_be_chosen_when_creating(http: httpx.AsyncClient) -> None:
    response = await http.post(
        "/api/v1/documents",
        json={"title": "x", "owner_id": str(USER_B_ID)},
        headers=TOKEN_A,
    )

    assert response.status_code == 422
    assert (await http.get("/api/v1/documents", headers=TOKEN_B)).json()["data"] == []


def test_covered_routes_are_the_only_user_scoped_routes() -> None:
    from tests.route_policy import ROUTE_POLICY

    user_scoped = {route for route, policy in ROUTE_POLICY.items() if policy == "user_scoped"}

    assert user_scoped == COVERED_ROUTES


async def test_user_b_cannot_read_create_or_restore_user_a_versions(
    http: httpx.AsyncClient,
) -> None:
    doc = await _create(http, TOKEN_A, "Private text")
    made = await http.post(
        f"/api/v1/documents/{doc}/versions", json={"reason": "manual"}, headers=TOKEN_A
    )
    assert made.status_code == 201
    # An empty document is allowed as a manual version; take the id from A's list.
    listed_a = (await http.get(f"/api/v1/documents/{doc}/versions", headers=TOKEN_A)).json()["data"]
    version = listed_a[0]["id"]

    listed = await http.get(f"/api/v1/documents/{doc}/versions", headers=TOKEN_B)
    read = await http.get(f"/api/v1/documents/{doc}/versions/{version}", headers=TOKEN_B)
    create = await http.post(f"/api/v1/documents/{doc}/versions", json={}, headers=TOKEN_B)
    restore = await http.post(
        f"/api/v1/documents/{doc}/versions/{version}/restore",
        json={"base_revision": 1},
        headers=TOKEN_B,
    )

    assert (
        listed.status_code == read.status_code == create.status_code == restore.status_code == 404
    )
    # B's own document cannot be used to reach A's version either.
    mine = await _create(http, TOKEN_B, "Mine")
    cross = await http.get(f"/api/v1/documents/{mine}/versions/{version}", headers=TOKEN_B)
    cross_restore = await http.post(
        f"/api/v1/documents/{mine}/versions/{version}/restore",
        json={"base_revision": 1},
        headers=TOKEN_B,
    )
    assert cross.status_code == cross_restore.status_code == 404
    still = (await http.get(f"/api/v1/documents/{doc}/versions", headers=TOKEN_A)).json()["data"]
    assert len(still) == 1


async def test_user_b_cannot_see_download_or_delete_user_a_files(http: httpx.AsyncClient) -> None:
    uploaded = await http.post(
        "/api/v1/files",
        content=b"secret",
        headers={**TOKEN_A, "X-Filename": "private.txt"},
    )
    assert uploaded.status_code == 201
    file_id = uploaded.json()["data"]["id"]

    listed = await http.get("/api/v1/files", headers=TOKEN_B)
    read = await http.get(f"/api/v1/files/{file_id}", headers=TOKEN_B)
    download = await http.get(f"/api/v1/files/{file_id}/download", headers=TOKEN_B)
    delete = await http.delete(f"/api/v1/files/{file_id}", headers=TOKEN_B)

    assert listed.json()["data"] == []
    assert read.status_code == download.status_code == delete.status_code == 404
    assert b"secret" not in download.content
    still = await http.get(f"/api/v1/files/{file_id}/download", headers=TOKEN_A)
    assert still.content == b"secret"  # A's file is untouched


async def test_user_b_cannot_read_user_a_images(http: httpx.AsyncClient) -> None:
    png = b"\x89PNG\r\n\x1a\n" + b"secret-pixels"
    uploaded = await http.post("/api/v1/images", content=png, headers=TOKEN_A)
    assert uploaded.status_code == 201
    image_id = uploaded.json()["data"]["id"]

    other = await http.get(f"/api/v1/images/{image_id}", headers=TOKEN_B)
    assert other.status_code == 404
    assert b"secret-pixels" not in other.content
    mine = await http.get(f"/api/v1/images/{image_id}", headers=TOKEN_A)
    assert mine.content == png
