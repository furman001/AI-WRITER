import pytest
from sqlalchemy import String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.db import Base, Database, OwnedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from tests.conftest import make_settings


class _Note(UUIDPrimaryKeyMixin, TimestampMixin, OwnedMixin, Base):
    """Throwaway model used only to verify the shared conventions."""

    __tablename__ = "_convention_check"

    title: Mapped[str] = mapped_column(String(100))


def test_owned_table_conventions() -> None:
    table = Base.metadata.tables[_Note.__tablename__]

    assert [column.name for column in table.primary_key.columns] == ["id"]
    assert table.c.owner_id.nullable is False
    assert table.c.owner_id.index is True
    assert table.c.created_at.nullable is False
    assert table.c.updated_at.nullable is False
    assert table.primary_key.name == "pk__convention_check"


def test_naming_convention_is_applied() -> None:
    convention = Base.metadata.naming_convention

    assert convention["pk"] == "pk_%(table_name)s"
    assert convention["fk"] == "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s"


def test_id_is_generated_by_application_and_database() -> None:
    id_column = Base.metadata.tables[_Note.__tablename__].c.id

    assert id_column.default is not None
    assert id_column.server_default is not None


@pytest.mark.db
@pytest.mark.usefixtures("requires_db")
async def test_session_dependency_runs_queries() -> None:
    database = Database(make_settings())
    try:
        async for session in database.session():
            result = await session.execute(text("SELECT 1"))
            assert result.scalar_one() == 1
    finally:
        await database.dispose()


@pytest.mark.db
@pytest.mark.usefixtures("requires_db")
async def test_ping_succeeds_against_real_database() -> None:
    database = Database(make_settings())
    try:
        assert await database.ping() is True
    finally:
        await database.dispose()
