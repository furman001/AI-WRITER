"""Uploading and viewing pictures for documents (ADR 0030)."""

import io
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy import text

from app.core.config import Settings
from app.infrastructure.images import sniff_image_type
from app.main import create_app
from tests.auth_helpers import USER_A_EMAIL, USER_A_ID, auth_header, make_token, make_verifier
from tests.conftest import make_settings

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
GIF = b"GIF89a" + b"\x00" * 32
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 24
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'

HEADERS = auth_header(make_token(USER_A_ID, USER_A_EMAIL))


def test_sniff_recognises_the_four_types_and_nothing_else() -> None:
    assert sniff_image_type(PNG) == "image/png"
    assert sniff_image_type(JPEG) == "image/jpeg"
    assert sniff_image_type(GIF) == "image/gif"
    assert sniff_image_type(WEBP) == "image/webp"
    assert sniff_image_type(SVG) is None
    assert sniff_image_type(b"RIFF\x00\x00\x00\x00WAVEfmt ") is None
    assert sniff_image_type(b"") is None
    assert sniff_image_type(b"hello") is None


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(
        allowed_emails=USER_A_EMAIL, storage_dir=str(tmp_path / "files"), max_image_bytes=2048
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


@pytest.mark.parametrize(
    ("data", "content_type"),
    [(PNG, "image/png"), (JPEG, "image/jpeg"), (GIF, "image/gif"), (WEBP, "image/webp")],
)
@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_upload_then_view_returns_the_same_bytes(
    http: httpx.AsyncClient, data: bytes, content_type: str
) -> None:
    created = await http.post("/api/v1/images", content=data, headers=HEADERS)
    assert created.status_code == 201
    body = created.json()["data"]
    assert body["content_type"] == content_type
    assert body["size_bytes"] == len(data)
    assert "storage_key" not in body

    shown = await http.get(f"/api/v1/images/{body['id']}", headers=HEADERS)
    assert shown.status_code == 200
    assert shown.content == data
    assert shown.headers["content-type"] == content_type
    assert shown.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in shown.headers["content-security-policy"]
    assert shown.headers["cache-control"].startswith("private")


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_the_type_comes_from_the_bytes_not_the_header(http: httpx.AsyncClient) -> None:
    created = await http.post(
        "/api/v1/images", content=PNG, headers={**HEADERS, "Content-Type": "text/html"}
    )
    assert created.status_code == 201
    assert created.json()["data"]["content_type"] == "image/png"


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_svg_and_other_files_are_refused(http: httpx.AsyncClient, tmp_path: Path) -> None:
    for payload in (
        SVG,
        b"<html><script>1</script></html>",
        b"plain text",
        io.BytesIO().getvalue(),
    ):
        response = await http.post("/api/v1/images", content=payload, headers=HEADERS)
        assert response.status_code in (415, 422)
    assert not [p for p in (tmp_path / "files").rglob("*") if p.is_file()]


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_too_large_is_refused_and_nothing_is_kept(
    http: httpx.AsyncClient, tmp_path: Path
) -> None:
    response = await http.post("/api/v1/images", content=PNG + b"\x00" * 4096, headers=HEADERS)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "FILE_TOO_LARGE"
    assert "image" in response.json()["error"]["message"]
    assert not [p for p in (tmp_path / "files").rglob("*") if p.is_file()]


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_unknown_or_malformed_ids_are_404_or_422(
    http: httpx.AsyncClient, app: FastAPI
) -> None:
    missing = await http.get("/api/v1/images/00000000-0000-0000-0000-000000000000", headers=HEADERS)
    assert missing.status_code == 404
    bad = await http.get("/api/v1/images/not-a-uuid", headers=HEADERS)
    assert bad.status_code == 422


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_requires_sign_in(http: httpx.AsyncClient) -> None:
    assert (await http.post("/api/v1/images", content=PNG)).status_code == 401
    assert (
        await http.get("/api/v1/images/00000000-0000-0000-0000-000000000000")
    ).status_code == 401


@pytest.mark.db
@pytest.mark.usefixtures("clean_identity_tables")
async def test_a_missing_stored_file_is_a_clean_404(
    http: httpx.AsyncClient, app: FastAPI, tmp_path: Path
) -> None:
    created = await http.post("/api/v1/images", content=PNG, headers=HEADERS)
    image_id = created.json()["data"]["id"]
    for path in (tmp_path / "files").rglob("*"):
        if path.is_file():
            path.unlink()
    response = await http.get(f"/api/v1/images/{image_id}", headers=HEADERS)
    assert response.status_code == 404
    async with app.state.database.session_factory() as session:
        count = (await session.execute(text("SELECT count(*) FROM images"))).scalar_one()
    assert count == 1
