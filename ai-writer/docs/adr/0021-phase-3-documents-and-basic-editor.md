# ADR 0021: Phase 3 documents and a basic editor (pulled forward)

**Status:** Accepted

## Context
The roadmap planned documents for Phase 4 and the editor for Phase 6. After sign-in worked
(Phase 2) the owner chose to build the first useful feature next: write and keep documents.
This builds on ADR 0011 (Tiptap JSON) and ADR 0012 (revision counter, D11).

## Decision
- Table `documents`: `owner_id` (FK to `profiles`, cascade), `title`, `content` (JSONB, Tiptap
  JSON, must be `{"type": "doc", ...}`, at most 1,000,000 bytes), `revision` (starts at 1),
  `deleted_at` (trash), `unique (id, owner_id)`. RLS enabled with no policies (as ADR 0020).
- Every query filters by `owner_id` from the verified principal. Another user's document is
  `404`, identical to a missing one. The owner cannot be sent in a body.
- Saving is an atomic compare-and-swap: `PATCH` carries `base_revision`; a mismatch answers
  `409 REVISION_CONFLICT` with the current revision and changes nothing. The browser never
  overwrites newer work silently.
- Trash is a soft delete. A trashed document cannot be edited (`409 CONFLICT`). Permanent
  delete is only allowed from the trash.
- The first `POST /documents` also ensures the profile row exists (composed in the API layer;
  modules do not import each other).
- JSON is stored with real Unicode characters (not `\uXXXX` escapes), so Urdu stays readable
  and compact.
- Not included: version checkpoints, folders, search, toolbar, AI, uploads, export.

## Consequences
The roadmap is re-labelled: phases 3 now includes documents and the basic editor; phase 4 keeps
folders and search. Two tabs editing one document get a clear conflict message instead of lost
text; merging is not attempted.
