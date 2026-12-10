# ADR 0005: Supabase PostgreSQL as the cloud database (D1)

**Status:** Accepted

## Context
One vendor for database, auth and storage lowers operational load for a personal project.

## Decision
Local development uses Docker Compose PostgreSQL 16; the cloud target is Supabase Postgres via the session pooler or a direct connection. Hosting of the app itself is deferred (D5).

## Consequences
Supabase-specific behaviour (Data API exposure, IPv6 direct hosts, pooler modes) is documented. Portable to any PostgreSQL because only standard SQL and SQLAlchemy are used.
