"""Shared test fixtures.

Database tests (marked ``db``) use TEST_DATABASE_URL (environment variable or backend/.env).
If that database is unreachable they are skipped locally; in CI set REQUIRE_DB_TESTS=1 so an
unreachable database fails the run instead of silently skipping.
"""

import asyncio
import os
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from dotenv import dotenv_values
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings, normalize_database_url
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parents[1]

# Port 1 is never listening: used where a test needs a guaranteed-unreachable database.
UNREACHABLE_DATABASE_URL = "postgresql+asyncpg://test:test@127.0.0.1:1/test"


def _test_database_url() -> str:
    raw = os.environ.get("TEST_DATABASE_URL") or dotenv_values(BACKEND_DIR / ".env").get(
        "TEST_DATABASE_URL"
    )
    return normalize_database_url(raw) if raw else UNREACHABLE_DATABASE_URL


TEST_DATABASE_URL = _test_database_url()


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": "test",
        "database_url": TEST_DATABASE_URL,
        "log_level": "WARNING",
        "db_connect_timeout": 2,
        "db_ping_timeout": 3,
        # No background worker in tests: they run jobs explicitly. Files go to a throwaway folder.
        "job_worker_enabled": False,
        "storage_dir": str(Path(tempfile.gettempdir()) / "ai-writer-test-storage"),
    }
    values.update(overrides)
    # _env_file=None: tests must not depend on a developer's local backend/.env.
    return Settings(_env_file=None, **values)  # type: ignore[arg-type]


async def _database_reachable(url: str) -> bool:
    engine = create_async_engine(url, connect_args={"timeout": 3})
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception:
        return False
    finally:
        await engine.dispose()
    return True


@pytest.fixture(scope="session")
def database_available() -> bool:
    return asyncio.run(_database_reachable(TEST_DATABASE_URL))


@pytest.fixture
def requires_db(database_available: bool) -> None:
    if database_available:
        return
    message = "TEST_DATABASE_URL is not set or the test database is unreachable"
    if os.environ.get("REQUIRE_DB_TESTS") == "1":
        pytest.fail(message)
    pytest.skip(message)


@pytest.fixture
def clean_identity_tables(requires_db: None) -> None:
    """Bring the test database to the latest schema and empty the identity tables."""
    from alembic import command
    from alembic.config import Config

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    command.upgrade(config, "head")

    async def truncate() -> None:
        engine = create_async_engine(TEST_DATABASE_URL)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    text(
                        "TRUNCATE profiles, user_settings, documents, folders, jobs, files, "
                        "images, document_versions CASCADE"
                    )
                )
        finally:
            await engine.dispose()

    asyncio.run(truncate())


@pytest.fixture
def settings() -> Settings:
    return make_settings()


@pytest.fixture
def app(settings: Settings) -> FastAPI:
    return create_app(settings)


@pytest_asyncio.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    # raise_app_exceptions=False: unhandled errors must surface as HTTP 500 responses,
    # exactly as they do under a real server.
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client
    await app.state.database.dispose()


@pytest.fixture
def temp_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """A monkeypatch that also clears settings-related variables from the process env."""
    for name in (
        "ENVIRONMENT",
        "LOG_LEVEL",
        "LOG_JSON",
        "CORS_ORIGINS",
        "DATABASE_URL",
        "DB_POOL_SIZE",
        "SUPABASE_URL",
        "ALLOWED_EMAILS",
    ):
        monkeypatch.delenv(name, raising=False)
    return monkeypatch
