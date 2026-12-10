# ADR 0004: Async SQLAlchemy 2 with asyncpg; Alembic owns the schema

**Status:** Accepted

## Context
Most request time is spent waiting on AI providers and I/O. asyncpg also works on Windows' default event loop, unlike psycopg's async mode.

## Decision
Async engine and sessions, explicit transactions, Alembic with an async `env.py`, constraint naming convention, UUID keys, `owner_id` mixin.

## Consequences
Behind a transaction pooler asyncpg needs prepared statements disabled, so the session pooler or a direct connection is used (database.md).
