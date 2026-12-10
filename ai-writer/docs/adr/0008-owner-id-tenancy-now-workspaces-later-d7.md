# ADR 0008: `owner_id` tenancy now, workspaces later (D7)

**Status:** Accepted

## Context
Personal release first, SaaS later.

## Decision
Every user-owned table has a non-null indexed `owner_id`. Workspaces and memberships arrive in Phase 12 with a policy function replacing `owner_id = principal`.

## Consequences
A later migration adds workspace IDs; because all access goes through repositories the change is localised.
