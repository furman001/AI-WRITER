# ADR 0020: Phase 2 identity: profiles, JWKS verification, e-mail allow-list

**Status:** Accepted

## Context
Phase 2 adds the first tables and sign-in (ADR 0006, ADR 0007, decisions D7 and D12).

## Decision
- `profiles` (id = Supabase user id, e-mail, display name, last seen) and `user_settings`
  (1:1, UI language and theme with CHECK constraints). A profile is created on the first
  authenticated request; there is no foreign key into Supabase's `auth` schema.
- Tokens are verified in the backend with the project's public JWKS, asymmetric algorithms only.
- Access is limited by an `ALLOWED_EMAILS` list in the backend (fail closed) in addition to
  disabling public signup in Supabase.
- Development tables stay in the local Docker database; Supabase is used for sign-in only until
  deployment (data migration to Supabase is a later, deliberate step; session pooler, D18).
- The browser pushes preference changes to `PATCH /me/settings` but does not yet pull them on a
  new device (browser storage stays the source of truth, avoiding the "language reverts" class of
  bug). Pulling server preferences is a Phase 3 item.

## Consequences
Provider replacement needs only a new `TokenVerifier`. Legacy HS256 Supabase projects are not
supported. The first user-scoped routes come with mandatory isolation tests.
