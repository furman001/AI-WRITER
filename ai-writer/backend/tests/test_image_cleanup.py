"""Removing pictures that no document, trashed document or saved version uses (ADR 0033)."""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import text

from app.core.config import Settings
from app.infrastructure.storage import StorageError
from app.main import create_app
from app.worker import run_forever
from app.worker.cleanup import cleanup_unused_images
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

HEADERS = auth_header(make_token(USER_A_ID, USER_A_EMAIL))
HEADERS_B = auth_header(make_token(USER_B_ID, USER_B_EMAIL))
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("clean_identity_tables")]


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(
        allowed_emails=f"{USER_A_EMAIL},{USER_B_EMAIL}",
        storage_dir=str(tmp_path / "files"),
        image_cleanup_mode="on",
    )


@pytest_asyncio.fixture
async def app(settings: Settings) -> AsyncIterator[FastAPI]:
    application = create_app(settings, token_verifier=make_verifier())
    yield application
    await application.state.database.dispose()


@pytest_asyncio.fixture
async def http(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


async def upload_image(http: httpx.AsyncClient, headers: dict[str, str] = HEADERS) -> str:
    response = await http.post("/api/v1/images", content=PNG, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["data"]["id"])


async def age(app: FastAPI, hours: int) -> None:
    """Make every picture look ``hours`` older."""
    async with app.state.database.engine.begin() as connection:
        await connection.execute(
            text("UPDATE images SET created_at = created_at - make_interval(hours => :h)"),
            {"h": hours},
        )


def content_with(*image_ids: str) -> dict[str, Any]:
    nodes: list[dict[str, Any]] = [
        {"type": "paragraph", "content": [{"type": "text", "text": "Hello"}]}
    ]
    nodes += [{"type": "image", "attrs": {"imageId": i, "alt": ""}} for i in image_ids]
    return {"type": "doc", "content": nodes}


async def make_document(
    http: httpx.AsyncClient, *image_ids: str, headers: dict[str, str] = HEADERS
) -> dict[str, Any]:
    created = (await http.post("/api/v1/documents", json={"title": "T"}, headers=headers)).json()[
        "data"
    ]
    return await save(http, created, *image_ids, headers=headers)


async def save(
    http: httpx.AsyncClient,
    document: dict[str, Any],
    *image_ids: str,
    headers: dict[str, str] = HEADERS,
) -> dict[str, Any]:
    response = await http.patch(
        f"/api/v1/documents/{document['id']}",
        json={"base_revision": document["revision"], "content": content_with(*image_ids)},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    saved: dict[str, Any] = response.json()["data"]
    return saved


async def image_rows(app: FastAPI) -> set[str]:
    async with app.state.database.engine.connect() as connection:
        rows = await connection.execute(text("SELECT id FROM images"))
        return {str(row[0]) for row in rows}


def count_files(root: Path) -> int:
    return len([p for p in root.rglob("*") if p.is_file()]) if root.exists() else 0


async def stored_files(settings: Settings) -> int:
    return await asyncio.to_thread(count_files, Path(settings.storage_dir))


async def sweep(app: FastAPI, settings: Settings) -> Any:
    return await cleanup_unused_images(app.state.database, app.state.storage, settings)


async def test_an_unused_old_picture_is_removed_with_its_file(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    await age(app, 25)
    assert await stored_files(settings) == 1

    result = await sweep(app, settings)

    assert (result.checked, result.unused, result.removed, result.failed) == (1, 1, 1, 0)
    assert image_id not in await image_rows(app)
    assert await stored_files(settings) == 0
    gone = await http.get(f"/api/v1/images/{image_id}", headers=HEADERS)
    assert gone.status_code == 404


async def test_a_picture_inside_the_grace_period_is_never_touched(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    await age(app, 23)

    result = await sweep(app, settings)

    assert result.checked == 0
    assert image_id in await image_rows(app)
    assert await stored_files(settings) == 1


async def test_a_picture_in_a_current_document_is_kept(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    await make_document(http, image_id)
    await age(app, 48)

    result = await sweep(app, settings)

    assert (result.checked, result.unused, result.removed) == (1, 0, 0)
    assert image_id in await image_rows(app)
    assert (await http.get(f"/api/v1/images/{image_id}", headers=HEADERS)).status_code == 200


async def test_a_picture_in_a_trashed_document_is_kept_until_it_is_deleted_forever(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    document = await make_document(http, image_id)
    assert (
        await http.delete(f"/api/v1/documents/{document['id']}", headers=HEADERS)
    ).status_code == 200
    await age(app, 48)

    await sweep(app, settings)
    assert image_id in await image_rows(app)

    forever = await http.delete(f"/api/v1/documents/{document['id']}/permanent", headers=HEADERS)
    assert forever.status_code == 200
    await sweep(app, settings)
    assert image_id not in await image_rows(app)


async def test_a_picture_that_only_an_old_version_uses_is_kept(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    document = await make_document(http, image_id)
    checkpoint = await http.post(
        f"/api/v1/documents/{document['id']}/versions", json={}, headers=HEADERS
    )
    assert checkpoint.status_code == 201
    await save(http, document)  # the picture is removed from the document itself
    await age(app, 48)

    result = await sweep(app, settings)

    assert (result.unused, result.removed) == (0, 0)
    assert image_id in await image_rows(app)


async def test_dry_run_counts_but_deletes_nothing(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    await upload_image(http)
    await age(app, 48)

    result = await cleanup_unused_images(
        app.state.database,
        app.state.storage,
        settings.model_copy(update={"image_cleanup_mode": "dry_run"}),
    )

    assert (result.unused, result.removed) == (1, 0)
    assert len(await image_rows(app)) == 1
    assert await stored_files(settings) == 1


async def test_mode_off_does_nothing(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    await upload_image(http)
    await age(app, 48)

    result = await cleanup_unused_images(
        app.state.database,
        app.state.storage,
        settings.model_copy(update={"image_cleanup_mode": "off"}),
    )

    assert result.checked == 0
    assert len(await image_rows(app)) == 1


async def test_when_the_file_cannot_be_removed_the_row_stays_for_the_next_sweep(
    http: httpx.AsyncClient,
    app: FastAPI,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    image_id = await upload_image(http)
    await age(app, 48)

    async def broken(key: str) -> None:
        raise StorageError("nope")

    monkeypatch.setattr(app.state.storage, "delete", broken)
    result = await sweep(app, settings)
    assert (result.unused, result.removed, result.failed) == (1, 0, 1)
    assert image_id in await image_rows(app)

    monkeypatch.undo()
    result = await sweep(app, settings)
    assert result.removed == 1
    assert image_id not in await image_rows(app)


async def test_owners_never_protect_each_others_pictures(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    a_image = await upload_image(http, HEADERS)
    b_image = await upload_image(http, HEADERS_B)
    # B puts A's picture id in B's own document. That must not keep A's picture alive.
    await make_document(http, a_image, headers=HEADERS_B)
    # A uses B's picture id in a document of A. That must not keep B's picture alive either.
    await make_document(http, b_image, headers=HEADERS)
    await age(app, 48)

    result = await sweep(app, settings)

    assert result.removed == 2
    assert await image_rows(app) == set()


async def test_a_second_sweep_finds_nothing_more(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    await upload_image(http)
    await age(app, 48)
    await sweep(app, settings)

    again = await sweep(app, settings)

    assert (again.checked, again.removed) == (0, 0)


async def test_the_worker_loop_runs_the_sweep(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    image_id = await upload_image(http)
    await age(app, 48)
    stop = asyncio.Event()
    fast = settings.model_copy(update={"job_poll_seconds": 0.05})
    task = asyncio.create_task(run_forever(app.state.database, app.state.storage, fast, stop))
    try:
        for _ in range(100):
            if image_id not in await image_rows(app):
                break
            await asyncio.sleep(0.05)
    finally:
        stop.set()
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(task, timeout=3)

    assert image_id not in await image_rows(app)
