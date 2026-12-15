"""Documents: create, list, open, save with revision checks, trash, restore, delete forever."""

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


def doc(*paragraphs: str) -> dict[str, Any]:
    return {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": text}]}
            for text in paragraphs
        ],
    }


async def create(http: httpx.AsyncClient, title: str = "My document") -> dict[str, Any]:
    response = await http.post("/api/v1/documents", json={"title": title}, headers=HEADERS)
    assert response.status_code == 201
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_requires_authentication(http: httpx.AsyncClient) -> None:
    assert (await http.get("/api/v1/documents")).status_code == 401
    assert (await http.post("/api/v1/documents", json={})).status_code == 401


async def test_create_returns_an_empty_revision_one_document(http: httpx.AsyncClient) -> None:
    created = await create(http, "  Chapter one  ")

    assert created["title"] == "Chapter one"
    assert created["revision"] == 1
    assert created["deleted_at"] is None
    assert created["content"]["type"] == "doc"


async def test_title_is_optional_and_length_limited(http: httpx.AsyncClient) -> None:
    untitled = await http.post("/api/v1/documents", json={}, headers=HEADERS)
    too_long = await http.post("/api/v1/documents", json={"title": "x" * 256}, headers=HEADERS)

    assert untitled.status_code == 201
    assert untitled.json()["data"]["title"] == ""
    assert too_long.status_code == 422


async def test_list_shows_newest_first_without_content(http: httpx.AsyncClient) -> None:
    first = await create(http, "First")
    second = await create(http, "Second")

    response = await http.get("/api/v1/documents", headers=HEADERS)

    items = response.json()["data"]
    assert [item["id"] for item in items] == [second["id"], first["id"]]
    assert "content" not in items[0]


async def test_save_increments_the_revision_and_stores_content(http: httpx.AsyncClient) -> None:
    created = await create(http)
    body = {"base_revision": 1, "title": "Renamed", "content": doc("Hello", "مرحبا")}

    saved = await http.patch(f"/api/v1/documents/{created['id']}", json=body, headers=HEADERS)
    opened = await http.get(f"/api/v1/documents/{created['id']}", headers=HEADERS)

    assert saved.status_code == 200
    assert saved.json()["data"]["revision"] == 2
    data = opened.json()["data"]
    assert data["title"] == "Renamed"
    assert data["content"] == doc("Hello", "مرحبا")  # Urdu/Arabic text round-trips


async def test_saving_with_an_old_revision_is_a_conflict_and_changes_nothing(
    http: httpx.AsyncClient,
) -> None:
    created = await create(http)
    url = f"/api/v1/documents/{created['id']}"
    await http.patch(url, json={"base_revision": 1, "content": doc("Tab one")}, headers=HEADERS)

    stale = await http.patch(
        url, json={"base_revision": 1, "content": doc("Tab two")}, headers=HEADERS
    )
    current = (await http.get(url, headers=HEADERS)).json()["data"]

    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "REVISION_CONFLICT"
    assert stale.json()["error"]["details"] == [{"current_revision": 2}]
    assert current["content"] == doc("Tab one")
    assert current["revision"] == 2


async def test_save_with_the_new_revision_succeeds_again(http: httpx.AsyncClient) -> None:
    created = await create(http)
    url = f"/api/v1/documents/{created['id']}"
    first = await http.patch(url, json={"base_revision": 1, "title": "A"}, headers=HEADERS)

    second = await http.patch(
        url,
        json={"base_revision": first.json()["data"]["revision"], "title": "B"},
        headers=HEADERS,
    )

    assert second.status_code == 200
    assert second.json()["data"]["revision"] == 3


@pytest.mark.parametrize(
    "body",
    [
        {"base_revision": 1},  # nothing to change
        {"title": "No revision"},
        {"base_revision": 0, "title": "x"},
        {"base_revision": 1, "content": {"type": "paragraph"}},  # not a document
        {"base_revision": 1, "content": "text"},
        {"base_revision": 1, "title": "x", "revision": 9},  # unknown field
        {"base_revision": 1, "title": "x" * 256},
    ],
)
async def test_invalid_updates_are_rejected(http: httpx.AsyncClient, body: dict[str, Any]) -> None:
    created = await create(http)

    response = await http.patch(f"/api/v1/documents/{created['id']}", json=body, headers=HEADERS)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_oversized_content_is_rejected(http: httpx.AsyncClient) -> None:
    created = await create(http)
    huge = doc("x" * 1_100_000)

    response = await http.patch(
        f"/api/v1/documents/{created['id']}",
        json={"base_revision": 1, "content": huge},
        headers=HEADERS,
    )

    assert response.status_code == 422


async def test_unknown_and_malformed_ids(http: httpx.AsyncClient) -> None:
    missing = await http.get(
        "/api/v1/documents/00000000-0000-4000-8000-000000000000", headers=HEADERS
    )
    malformed = await http.get("/api/v1/documents/not-a-uuid", headers=HEADERS)

    assert missing.status_code == 404
    assert malformed.status_code == 422


async def test_trash_restore_and_delete_forever(http: httpx.AsyncClient) -> None:
    created = await create(http, "Draft")
    url = f"/api/v1/documents/{created['id']}"

    trashed = await http.delete(url, headers=HEADERS)
    active = (await http.get("/api/v1/documents", headers=HEADERS)).json()["data"]
    in_trash = (await http.get("/api/v1/documents?trashed=true", headers=HEADERS)).json()["data"]

    assert trashed.status_code == 200
    assert trashed.json()["data"]["deleted_at"] is not None
    assert active == []
    assert [item["id"] for item in in_trash] == [created["id"]]

    restored = await http.post(f"{url}/restore", headers=HEADERS)
    assert restored.json()["data"]["deleted_at"] is None
    assert len((await http.get("/api/v1/documents", headers=HEADERS)).json()["data"]) == 1

    await http.delete(url, headers=HEADERS)
    forever = await http.delete(f"{url}/permanent", headers=HEADERS)
    assert forever.status_code == 200
    assert (await http.get(url, headers=HEADERS)).status_code == 404


async def test_delete_forever_refuses_documents_that_are_not_in_the_trash(
    http: httpx.AsyncClient,
) -> None:
    created = await create(http)

    response = await http.delete(f"/api/v1/documents/{created['id']}/permanent", headers=HEADERS)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert (
        await http.get(f"/api/v1/documents/{created['id']}", headers=HEADERS)
    ).status_code == 200


async def test_trashed_documents_cannot_be_edited(http: httpx.AsyncClient) -> None:
    created = await create(http)
    url = f"/api/v1/documents/{created['id']}"
    await http.delete(url, headers=HEADERS)

    response = await http.patch(url, json={"base_revision": 1, "title": "x"}, headers=HEADERS)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"


async def test_trash_and_restore_are_idempotent(http: httpx.AsyncClient) -> None:
    created = await create(http)
    url = f"/api/v1/documents/{created['id']}"

    assert (await http.post(f"{url}/restore", headers=HEADERS)).status_code == 200
    assert (await http.delete(url, headers=HEADERS)).status_code == 200
    assert (await http.delete(url, headers=HEADERS)).status_code == 200


async def save(http: httpx.AsyncClient, doc_id: str, revision: int, **changes: Any) -> None:
    response = await http.patch(
        f"/api/v1/documents/{doc_id}", json={"base_revision": revision, **changes}, headers=HEADERS
    )
    assert response.status_code == 200


async def titles(http: httpx.AsyncClient, query: str = "") -> list[str]:
    response = await http.get(f"/api/v1/documents{query}", headers=HEADERS)
    assert response.status_code == 200
    return [item["title"] for item in response.json()["data"]]


async def test_search_matches_title_and_body_text_ignoring_case(http: httpx.AsyncClient) -> None:
    one = await create(http, "Budget notes")
    two = await create(http, "Trip")
    await save(http, two["id"], 1, content=doc("Flights to ISLAMABAD in May", "مرحبا دنیا"))
    await create(http, "Other")

    assert await titles(http, "?q=budget") == ["Budget notes"]
    assert await titles(http, "?q=islamabad") == ["Trip"]
    assert await titles(http, "?q=دنیا") == ["Trip"]
    assert await titles(http, "?q=nothing-matches") == []
    assert one["id"]


async def test_search_ignores_editor_markup_and_treats_wildcards_literally(
    http: httpx.AsyncClient,
) -> None:
    created = await create(http, "Notes")
    await save(http, created["id"], 1, content=doc("50% done", "snake_case"))

    assert await titles(http, "?q=paragraph") == []  # a JSON type name, not user text
    assert await titles(http, "?q=50%25") == ["Notes"]
    assert await titles(http, "?q=%25") == ["Notes"]  # a literal percent sign exists
    assert await titles(http, "?q=a_e") == []  # '_' is not a wildcard
    assert await titles(http, "?q=snake_c") == ["Notes"]


async def test_search_follows_edits_and_respects_the_trash(http: httpx.AsyncClient) -> None:
    created = await create(http, "Draft")
    await save(http, created["id"], 1, content=doc("alpha"))
    await save(http, created["id"], 2, content=doc("beta"))

    assert await titles(http, "?q=alpha") == []
    assert await titles(http, "?q=beta") == ["Draft"]

    await http.delete(f"/api/v1/documents/{created['id']}", headers=HEADERS)
    assert await titles(http, "?q=beta") == []
    assert await titles(http, "?q=beta&trashed=true") == ["Draft"]


async def test_overlong_search_text_is_rejected(http: httpx.AsyncClient) -> None:
    response = await http.get(f"/api/v1/documents?q={'x' * 101}", headers=HEADERS)

    assert response.status_code == 422


async def test_sorting(http: httpx.AsyncClient) -> None:
    for name in ("banana", "Apple", "cherry"):
        await create(http, name)

    assert await titles(http, "?sort=title") == ["Apple", "banana", "cherry"]
    assert await titles(http, "?sort=created") == ["cherry", "Apple", "banana"]
    assert await titles(http) == ["cherry", "Apple", "banana"]  # newest edit first
    assert (await http.get("/api/v1/documents?sort=bogus", headers=HEADERS)).status_code == 422


async def test_recent_edit_moves_a_document_to_the_top(http: httpx.AsyncClient) -> None:
    first = await create(http, "First")
    await create(http, "Second")
    await save(http, first["id"], 1, title="First edited")

    assert await titles(http) == ["First edited", "Second"]


async def test_duplicate_copies_content_with_a_new_identity(http: httpx.AsyncClient) -> None:
    original = await create(http, "Report")
    await save(http, original["id"], 1, content=doc("Findings"))

    copy = await http.post(f"/api/v1/documents/{original['id']}/duplicate", headers=HEADERS)

    data = copy.json()["data"]
    assert copy.status_code == 201
    assert data["id"] != original["id"]
    assert data["title"] == "Report (copy)"
    assert data["revision"] == 1
    assert data["content"] == doc("Findings")
    assert await titles(http, "?q=findings") == ["Report (copy)", "Report"]  # copy is searchable


async def test_duplicate_accepts_a_title_and_works_for_trashed_documents(
    http: httpx.AsyncClient,
) -> None:
    original = await create(http, "Old")
    await http.delete(f"/api/v1/documents/{original['id']}", headers=HEADERS)

    copy = await http.post(
        f"/api/v1/documents/{original['id']}/duplicate",
        json={"title": "نقل"},
        headers=HEADERS,
    )

    assert copy.status_code == 201
    assert copy.json()["data"]["title"] == "نقل"
    assert copy.json()["data"]["deleted_at"] is None


async def test_duplicate_of_unknown_document_and_bad_body(http: httpx.AsyncClient) -> None:
    missing = await http.post(
        "/api/v1/documents/00000000-0000-4000-8000-000000000000/duplicate", headers=HEADERS
    )
    original = await create(http)
    extra = await http.post(
        f"/api/v1/documents/{original['id']}/duplicate", json={"owner_id": "x"}, headers=HEADERS
    )

    assert missing.status_code == 404
    assert extra.status_code == 422
