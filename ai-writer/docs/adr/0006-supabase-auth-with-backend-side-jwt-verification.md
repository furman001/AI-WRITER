# ADR 0006: Supabase Auth with backend-side JWT verification (Phase 2)

**Status:** Accepted

## Context
Avoid building password handling, email flows and token issuance.

## Decision
The browser authenticates with Supabase; FastAPI verifies the JWT using the project's signing keys (JWKS) and builds a principal. Verification sits behind an interface so another provider can replace it. Public signup is disabled; an optional email allow-list is checked by the backend.

## Consequences
Auth users live in Supabase's `auth` schema; application tables reference only the user's UUID (no foreign key into `auth`), so Alembic and a provider change stay independent.
