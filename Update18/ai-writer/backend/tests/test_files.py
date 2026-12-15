"""Uploading, listing, downloading and deleting files, and the job worker (ADR 0028/0029)."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import text

from app.core.config import Settings
from app.main import create_app
from app.worker import process_next_job
from tests.auth_helpers import USER_A_EMAIL, USER_A_ID, auth_header, make_token, make_verifier
from tests.conftest import make_settings
from tests.file_samples import make_docx, make_pdf

HEADERS = auth_header(make_token(USER_A_ID, USER_A_EMAIL))
BINARY = {"Content-Type": "application/octet-stream"}

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("clean_identity_tables")]


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(
        allowed_emails=USER_A_EMAIL, storage_dir=str(tmp_path / "files"), max_upload_bytes=200_000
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


async def upload(
    http: httpx.AsyncClient, name: str, data: bytes, headers: dict[str, str] | None = None
) -> httpx.Response:
    return await http.post(
        "/api/v1/files",
        content=data,
        headers={**(headers or HEADERS), "X-Filename": quote(name)},
    )


def stored_files(root: Path) -> list[Path]:
    return [p for p in root.rglob("*") if p.is_file()]


def is_two_levels_below(path: Path, root: Path) -> bool:
    return path.parent.parent.resolve() == root.resolve()


async def run_jobs(app: FastAPI, settings: Settings) -> int:
    done = 0
    while await process_next_job(app.state.database, app.state.storage, settings):
        done += 1
    return done


async def file_info(http: httpx.AsyncClient, file_id: str) -> dict[str, Any]:
    response = await http.get(f"/api/v1/files/{file_id}", headers=HEADERS)
    assert response.status_code == 200
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_requires_authentication(http: httpx.AsyncClient) -> None:
    assert (await http.get("/api/v1/files")).status_code == 401
    assert (
        await http.post("/api/v1/files", content=b"x", headers={"X-Filename": "a.txt"})
    ).status_code == 401


async def test_upload_is_stored_queued_and_then_turned_into_a_document(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    response = await upload(http, "My notes.txt", "پہلی سطر\nSecond line".encode())
    assert response.status_code == 201
    created = response.json()["data"]
    assert created["status"] == "queued"
    assert created["kind"] == "text"
    assert created["original_name"] == "My notes.txt"
    assert "storage_key" not in created
    assert created["document_id"] is None

    assert await run_jobs(app, settings) == 1

    done = await file_info(http, created["id"])
    assert done["status"] == "processed"
    assert done["document_id"] is not None
    document = (await http.get(f"/api/v1/documents/{done['document_id']}", headers=HEADERS)).json()[
        "data"
    ]
    assert document["title"] == "My notes"
    assert document["content"]["type"] == "doc"
    found = (await http.get("/api/v1/documents?q=Second", headers=HEADERS)).json()["data"]
    assert [d["id"] for d in found] == [done["document_id"]]  # extracted text is searchable


async def test_docx_and_pdf_become_documents(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    word = (await upload(http, "Report.docx", make_docx())).json()["data"]
    pdf = (await upload(http, "Paper.PDF", make_pdf("Hello PDF", "Page two"))).json()["data"]

    assert await run_jobs(app, settings) == 2

    assert (await file_info(http, word["id"]))["status"] == "processed"
    pdf_done = await file_info(http, pdf["id"])
    assert pdf_done["status"] == "processed"
    assert pdf_done["page_count"] == 2


async def test_a_bad_file_fails_with_a_code_and_is_not_retried(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    scanned = (await upload(http, "scan.pdf", make_pdf(None))).json()["data"]

    assert await run_jobs(app, settings) == 1

    waiting = await file_info(http, scanned["id"])
    # A scan has no text: it now waits for the owner to ask for OCR (ADR 0031).
    assert waiting["status"] == "needs_ocr"
    assert waiting["error_code"] == "NO_TEXT"
    assert waiting["document_id"] is None
    assert await run_jobs(app, settings) == 0  # nothing left to retry


async def test_unexpected_errors_are_retried_then_fail(
    http: httpx.AsyncClient,
    app: FastAPI,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import app.worker.runner as runner

    def boom(*_: object, **__: object) -> None:
        raise RuntimeError("parser crashed")

    monkeypatch.setattr(runner, "extract", boom)
    monkeypatch.setattr(runner, "RETRY_DELAY_SECONDS", 0.0)
    created = (await upload(http, "a.txt", b"hello")).json()["data"]

    for _ in range(3):
        assert await process_next_job(app.state.database, app.state.storage, settings)
    assert not await process_next_job(app.state.database, app.state.storage, settings)

    failed = await file_info(http, created["id"])
    assert failed["status"] == "failed"
    assert failed["error_code"] == "INTERNAL_ERROR"
    async with app.state.database.engine.connect() as connection:
        row = (await connection.execute(text("SELECT status, attempts FROM jobs"))).one()
    assert (row.status, row.attempts) == ("failed", 3)


async def test_a_job_abandoned_while_running_is_picked_up_again(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    created = (await upload(http, "a.txt", b"hello")).json()["data"]
    async with app.state.database.engine.begin() as connection:
        await connection.execute(
            text(
                "UPDATE jobs SET status = 'running', attempts = 1, "
                "locked_at = now() - interval '10 minutes'"
            )
        )

    assert await run_jobs(app, settings) == 1
    assert (await file_info(http, created["id"]))["status"] == "processed"


async def test_a_job_that_is_still_running_is_left_alone(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    await upload(http, "a.txt", b"hello")
    async with app.state.database.engine.begin() as connection:
        await connection.execute(
            text("UPDATE jobs SET status = 'running', locked_at = now() - interval '10 seconds'")
        )
    assert await run_jobs(app, settings) == 0


async def test_validation_errors(http: httpx.AsyncClient) -> None:
    unsupported = await upload(http, "tool.exe", b"MZ....")
    assert unsupported.status_code == 415
    assert unsupported.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"
    assert (await upload(http, "old.doc", b"x")).status_code == 415

    too_big = await upload(http, "big.txt", b"a" * 200_001)
    assert too_big.status_code == 413
    assert too_big.json()["error"]["code"] == "FILE_TOO_LARGE"

    assert (await upload(http, "empty.txt", b"")).status_code == 422
    fake_pdf = await upload(http, "fake.pdf", b"just text")
    assert fake_pdf.status_code == 422
    assert fake_pdf.json()["error"]["code"] == "INVALID_FILE"
    assert (await upload(http, "fake.docx", b"PK\x03\x04junk")).status_code == 422
    assert (await upload(http, "binary.txt", b"a\x00b")).status_code == 422

    no_name = await http.post("/api/v1/files", content=b"x", headers=HEADERS)
    assert no_name.status_code == 422
    assert (await http.get("/api/v1/files", headers=HEADERS)).json()["data"] == []


async def test_oversize_is_refused_from_the_declared_length(http: httpx.AsyncClient) -> None:
    response = await http.post(
        "/api/v1/files",
        content=b"a" * 10,
        headers={**HEADERS, "X-Filename": "a.txt", "Content-Length": "999999999"},
    )
    assert response.status_code in (400, 413)


async def test_a_path_in_the_file_name_cannot_reach_the_storage_folder(
    http: httpx.AsyncClient, settings: Settings
) -> None:
    created = (await upload(http, "../../evil/../secret.txt", b"hello")).json()["data"]
    assert created["original_name"] == "secret.txt"
    root = Path(settings.storage_dir)
    stored = stored_files(root)
    assert len(stored) == 1
    assert is_two_levels_below(stored[0], root)
    assert stored[0].name == created["id"]


async def test_download_is_an_attachment_with_a_neutral_type(http: httpx.AsyncClient) -> None:
    created = (await upload(http, "Notes اردو.txt", b"hello")).json()["data"]

    response = await http.get(f"/api/v1/files/{created['id']}/download", headers=HEADERS)

    assert response.status_code == 200
    assert response.content == b"hello"
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"].startswith("attachment; filename*=UTF-8''")
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_delete_removes_the_original_but_keeps_the_document(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    created = (await upload(http, "a.txt", b"hello")).json()["data"]
    await run_jobs(app, settings)
    done = await file_info(http, created["id"])

    deleted = await http.delete(f"/api/v1/files/{created['id']}", headers=HEADERS)

    assert deleted.status_code == 200
    assert (await http.get(f"/api/v1/files/{created['id']}", headers=HEADERS)).status_code == 404
    assert (await http.delete(f"/api/v1/files/{created['id']}", headers=HEADERS)).status_code == 404
    assert (
        await http.get(f"/api/v1/documents/{done['document_id']}", headers=HEADERS)
    ).status_code == 200
    assert stored_files(Path(settings.storage_dir)) == []


async def test_deleting_a_file_before_it_is_processed_cancels_its_job(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    created = (await upload(http, "a.txt", b"hello")).json()["data"]
    await http.delete(f"/api/v1/files/{created['id']}", headers=HEADERS)
    assert await run_jobs(app, settings) == 0
    assert (await http.get("/api/v1/documents", headers=HEADERS)).json()["data"] == []


async def test_deleting_the_document_keeps_the_file(
    http: httpx.AsyncClient, app: FastAPI, settings: Settings
) -> None:
    created = (await upload(http, "a.txt", b"hello")).json()["data"]
    await run_jobs(app, settings)
    document_id = (await file_info(http, created["id"]))["document_id"]
    await http.delete(f"/api/v1/documents/{document_id}", headers=HEADERS)
    await http.delete(f"/api/v1/documents/{document_id}/permanent", headers=HEADERS)

    after = await file_info(http, created["id"])
    assert after["status"] == "processed"
    assert after["document_id"] is None


async def test_names_and_text_are_never_logged(
    http: httpx.AsyncClient,
    app: FastAPI,
    settings: Settings,
    capsys: pytest.CaptureFixture[str],
) -> None:
    from app.core.logging import configure_logging

    configure_logging(level="INFO", json_logs=False)
    await upload(http, "TopSecretName.txt", b"TopSecretBody")
    await run_jobs(app, settings)
    captured = capsys.readouterr()
    output = captured.out + captured.err
    assert "job_done" in output
    assert "TopSecretName" not in output
    assert "TopSecretBody" not in output


async def test_the_worker_started_with_the_app_processes_uploads(tmp_path: Path) -> None:
    settings = make_settings(
        allowed_emails=USER_A_EMAIL,
        storage_dir=str(tmp_path / "files"),
        job_worker_enabled=True,
        job_poll_seconds=0.05,
    )
    application = create_app(settings, token_verifier=make_verifier())
    transport = httpx.ASGITransport(app=application, raise_app_exceptions=False)
    async with (
        application.router.lifespan_context(application),
        httpx.AsyncClient(transport=transport, base_url="http://testserver") as client,
    ):
        created = (await upload(client, "live.txt", b"hello")).json()["data"]
        status = "queued"
        for _ in range(100):
            status = (await file_info(client, created["id"]))["status"]
            if status == "processed":
                break
            await asyncio.sleep(0.05)
    assert status == "processed"
