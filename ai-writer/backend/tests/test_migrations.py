"""Alembic migration smoke test against the TEST database (never the development database)."""

import asyncio

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.conftest import BACKEND_DIR, TEST_DATABASE_URL


def _alembic_config() -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    # configparser treats % as interpolation: escape it.
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    return config


async def _read_current_revision() -> str | None:
    engine = create_async_engine(TEST_DATABASE_URL)
    try:
        async with engine.connect() as connection:
            result = await connection.execute(text("SELECT version_num FROM alembic_version"))
            row = result.first()
            return None if row is None else str(row[0])
    finally:
        await engine.dispose()


def test_migration_history_has_a_single_head() -> None:
    script = ScriptDirectory.from_config(_alembic_config())

    assert script.get_heads() == ["0001"]


@pytest.mark.db
@pytest.mark.usefixtures("requires_db")
def test_upgrade_and_downgrade_round_trip() -> None:
    # Synchronous test on purpose: Alembic's env.py starts its own event loop (asyncio.run).
    config = _alembic_config()

    command.upgrade(config, "head")
    assert asyncio.run(_read_current_revision()) == "0001"

    command.downgrade(config, "base")
    assert asyncio.run(_read_current_revision()) is None
