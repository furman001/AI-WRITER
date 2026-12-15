"""Version history: checkpoints, throttling, retention, restore (ADR 0026)."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import text

from app.main import create_app
from tests.auth_helpers import USER_A_EMAIL, USER_A_ID, auth_header, make_token, make_verifier
from tests.conftest import make_settings

HEADERS = auth_header(make_token(USER_A_ID, USER_A_EMAIL))

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("clean_identity_tables")]


@pytest_asyncio.fixture
async def app() -> AsyncIterator[FastAPI]:
    application = create_app(
        make_settings(allowed_emails=USER_A_EMAIL), token_verifier=make_verifier()
    )
    yield application
    await application.state.database.dispose()


@pytest_asyncio.fixture
async def http(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


def doc(*paragraphs: str) -> dict[str, Any]:
    return {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": text}]}
            for text in paragraphs
        ],
    }


async def make_document(http: httpx.AsyncClient, *paragraphs: str) -> dict[str, Any]:
    created = (await http.post("/api/v1/documents", json={"title": "T"}, headers=HEADERS)).json()[
        "data"
    ]
    if paragraphs:
        return await save(http, created, *paragraphs)
    return dict(created)


async def save(
    http: httpx.AsyncClient, document: dict[str, Any], *paragraphs: str
) -> dict[str, Any]:
    response = await http.patch(
        f"/api/v1/documents/{document['id']}",
        json={"base_revision": document["revision"], "content": doc(*paragraphs)},
        headers=HEADERS,
    )
    assert response.status_code == 200
    saved: dict[str, Any] = response.json()["data"]
    return saved


async def checkpoint(
    http: httpx.AsyncClient, document_id: str, reason: str | None = None
) -> dict[str, Any]:
    body = {} if reason is None else {"reason": reason}
    response = await http.post(
        f"/api/v1/documents/{document_id}/versions", json=body, headers=HEADERS
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def versions(http: httpx.AsyncClient, document_id: str) -> list[dict[str, Any]]:
    response = await http.get(f"/api/v1/documents/{document_id}/versions", headers=HEADERS)
    assert response.status_code == 200
    data: list[dict[str, Any]] = response.json()["data"]
    return data


async def age_versions(app: FastAPI, minutes: int) -> None:
    async with app.state.database.engine.begin() as connection:
        await connection.execute(
            text(
                "UPDATE document_versions SET created_at = created_at - make_interval(mins => :m)"
            ),
            {"m": minutes},
        )


async def test_requires_authentication(http: httpx.AsyncClient) -> None:
    document = await make_document(http, "Hello")
    assert (await http.get(f"/api/v1/documents/{document['id']}/versions")).status_code == 401


async def test_manual_checkpoint_saves_the_saved_state_and_lists_newest_first(
    http: httpx.AsyncClient,
) -> None:
    document = await make_document(http, "First draft")
    first = await checkpoint(http, document["id"])
    assert first["created"] is True
    assert first["version"]["reason"] == "manual"
    assert first["version"]["char_count"] == len("First draft")

    document = await save(http, document, "Second draft")
    await checkpoint(http, document["id"], "ai_accepted")

    listed = await versions(http, document["id"])
    assert [v["reason"] for v in listed] == ["ai_accepted", "manual"]
    assert "content" not in listed[0]

    detail = (
        await http.get(
            f"/api/v1/documents/{document['id']}/versions/{listed[1]['id']}", headers=HEADERS
        )
    ).json()["data"]
    assert detail["content"] == doc("First draft")


async def test_same_content_is_not_saved_twice(http: httpx.AsyncClient) -> None:
    document = await make_document(http, "Same")
    await checkpoint(http, document["id"])
    again = await checkpoint(http, document["id"], "manual")

    assert again["created"] is False
    assert len(await versions(http, document["id"])) == 1


async def test_auto_checkpoints_wait_five_minutes_and_skip_empty_documents(
    http: httpx.AsyncClient, app: FastAPI
) -> None:
    empty = await make_document(http)
    assert (await checkpoint(http, empty["id"], "auto"))["created"] is False
    assert await versions(http, empty["id"]) == []

    document = await make_document(http, "One")
    assert (await checkpoint(http, document["id"], "auto"))["created"] is True
    document = await save(http, document, "Two")
    assert (await checkpoint(http, document["id"], "auto"))["created"] is False  # too soon
    assert (await checkpoint(http, document["id"], "manual"))["created"] is True  # manual: always

    await age_versions(app, 6)
    document = await save(http, document, "Three")
    assert (await checkpoint(http, document["id"], "auto"))["created"] is True


async def test_keeps_only_the_latest_fifty(http: httpx.AsyncClient) -> None:
    document = await make_document(http, "v0")
    for number in range(1, 53):
        await checkpoint(http, document["id"])
        document = await save(http, document, f"v{number}")
    listed = await versions(http, document["id"])
    assert len(listed) == 50


async def test_restore_replaces_content_and_saves_the_current_text_first(
    http: httpx.AsyncClient,
) -> None:
    document = await make_document(http, "Old text")
    old = (await checkpoint(http, document["id"]))["version"]
    document = await save(http, document, "New text")

    response = await http.post(
        f"/api/v1/documents/{document['id']}/versions/{old['id']}/restore",
        json={"base_revision": document["revision"]},
        headers=HEADERS,
    )
    restored = response.json()["data"]

    assert response.status_code == 200
    assert restored["content"] == doc("Old text")
    assert restored["revision"] == document["revision"] + 1
    reasons = [v["reason"] for v in await versions(http, document["id"])]
    assert reasons == ["before_restore", "manual"]
    # The text that was replaced can be brought back.
    before = (await versions(http, document["id"]))[0]
    back = (
        await http.get(
            f"/api/v1/documents/{document['id']}/versions/{before['id']}", headers=HEADERS
        )
    ).json()["data"]
    assert back["content"] == doc("New text")
    # Search follows the restored text.
    found = (await http.get("/api/v1/documents?q=Old", headers=HEADERS)).json()["data"]
    assert [d["id"] for d in found] == [document["id"]]


async def test_restore_with_a_stale_revision_is_a_conflict_and_changes_nothing(
    http: httpx.AsyncClient,
) -> None:
    document = await make_document(http, "Old text")
    old = (await checkpoint(http, document["id"]))["version"]
    newer = await save(http, document, "New text")

    response = await http.post(
        f"/api/v1/documents/{document['id']}/versions/{old['id']}/restore",
        json={"base_revision": document["revision"]},  # stale
        headers=HEADERS,
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "REVISION_CONFLICT"
    current = (await http.get(f"/api/v1/documents/{document['id']}", headers=HEADERS)).json()[
        "data"
    ]
    assert current["content"] == doc("New text")
    assert current["revision"] == newer["revision"]
    assert len(await versions(http, document["id"])) == 1


async def test_trashed_documents_cannot_get_new_versions_or_be_restored(
    http: httpx.AsyncClient,
) -> None:
    document = await make_document(http, "Text")
    version = (await checkpoint(http, document["id"]))["version"]
    await http.delete(f"/api/v1/documents/{document['id']}", headers=HEADERS)

    new = await http.post(f"/api/v1/documents/{document['id']}/versions", json={}, headers=HEADERS)
    restore = await http.post(
        f"/api/v1/documents/{document['id']}/versions/{version['id']}/restore",
        json={"base_revision": document["revision"]},
        headers=HEADERS,
    )
    assert new.status_code == restore.status_code == 409
    assert len(await versions(http, document["id"])) == 1  # history is still readable


async def test_validation_and_not_found(http: httpx.AsyncClient) -> None:
    document = await make_document(http, "Text")
    missing = "00000000-0000-4000-8000-000000000000"
    base = f"/api/v1/documents/{document['id']}/versions"

    assert (
        await http.post(base, json={"reason": "before_restore"}, headers=HEADERS)
    ).status_code == 422  # server-only reason
    assert (await http.post(base, json={"extra": 1}, headers=HEADERS)).status_code == 422
    assert (await http.get(f"{base}/{missing}", headers=HEADERS)).status_code == 404
    assert (
        await http.post(f"{base}/{missing}/restore", json={"base_revision": 1}, headers=HEADERS)
    ).status_code == 404
    assert (
        await http.post(f"{base}/{missing}/restore", json={}, headers=HEADERS)
    ).status_code == 422
    assert (
        await http.get(f"/api/v1/documents/{missing}/versions", headers=HEADERS)
    ).status_code == 404


async def test_deleting_a_document_forever_deletes_its_versions(
    http: httpx.AsyncClient, app: FastAPI
) -> None:
    document = await make_document(http, "Text")
    await checkpoint(http, document["id"])
    await http.delete(f"/api/v1/documents/{document['id']}", headers=HEADERS)
    await http.delete(f"/api/v1/documents/{document['id']}/permanent", headers=HEADERS)

    async with app.state.database.engine.connect() as connection:
        count = (await connection.execute(text("SELECT count(*) FROM document_versions"))).scalar()
    assert count == 0
