"""Async engine and session management.

The engine is created lazily by SQLAlchemy: building ``Database`` never opens a connection, so
the application starts even when PostgreSQL is down (the readiness endpoint reports it).

Transactions: sessions do not autocommit. Services open explicit transactions with
``async with session.begin():`` so each use case commits or rolls back as one unit.
"""

import asyncio
import json
from collections.abc import AsyncIterator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings
from app.core.logging import get_logger

logger = get_logger(__name__)


def _dump_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


class Database:
    """Owns the async engine and session factory for one application instance."""

    def __init__(self, settings: Settings) -> None:
        self._ping_timeout = settings.db_ping_timeout
        self.engine: AsyncEngine = create_async_engine(
            settings.database_url.get_secret_value(),
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_timeout=settings.db_pool_timeout,
            pool_pre_ping=True,
            echo=settings.db_echo,
            connect_args={"timeout": settings.db_connect_timeout},
            # Store Urdu/Arabic text as real characters, not \\uXXXX escapes (smaller, and
            # also works on databases whose encoding is not UTF-8).
            json_serializer=_dump_json,
        )
        self.session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            self.engine, expire_on_commit=False
        )

    async def session(self) -> AsyncIterator[AsyncSession]:
        """Yield a session and always close it (used as a FastAPI dependency)."""
        async with self.session_factory() as session:
            yield session

    async def ping(self) -> bool:
        """Return True if a trivial query succeeds within the configured timeout."""
        try:
            async with asyncio.timeout(self._ping_timeout):
                async with self.engine.connect() as connection:
                    await connection.execute(text("SELECT 1"))
        except Exception as exc:
            # Log the exception type only: connection errors can contain host names.
            logger.warning("database_ping_failed", error_type=type(exc).__name__)
            return False
        return True

    async def dispose(self) -> None:
        await self.engine.dispose()
