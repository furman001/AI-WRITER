# ADR 0007: Authorization boundary is the backend's repository layer; RLS is deny-all against the Data API (correction)

**Status:** Accepted

## Context
Architecture Specification v1.0 claimed RLS was a second layer for backend queries. That is false: the backend connects with a privileged role that bypasses RLS.

## Decision
Repository methods require a principal and scope by `owner_id`. Composite foreign keys prevent cross-owner links at the database level. Every table has RLS enabled with no policies for `anon`/`authenticated` to block direct Data API access. Enforceable RLS for backend queries is an optional hardening (D16).

## Consequences
Correctness depends on repositories, so cross-user isolation tests are mandatory for every user-scoped route (route policy registry). See security.md.
