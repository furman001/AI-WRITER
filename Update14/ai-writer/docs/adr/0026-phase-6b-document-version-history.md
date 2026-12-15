# ADR 0026: Phase 6 Part B - document version history

Status: accepted

## Decision
- New table `document_versions` (migration 0006): `id, owner_id, document_id, reason, title, content (JSONB), text_content, created_at`. Composite FK `(document_id, owner_id)` to `documents(id, owner_id)` with `ON DELETE CASCADE`, so versions can never point at another owner's document and disappear with the document. RLS enabled (deny-all for the Data API, not the backend's protection).
- Reasons: `auto`, `manual`, `ai_accepted` (client may request these) and `before_restore` (server only).
- The server snapshots the document's **saved** state. The client never sends content for a version, so a version cannot be forged or oversized; the client saves pending edits first.
- Skipped when the content equals the latest version. `auto` is also skipped when the latest version is under 5 minutes old, or the document is still empty. Manual and AI checkpoints are never throttled.
- Retention: the latest 50 versions per document (older ones deleted in the same transaction).
- Restore (`POST .../versions/{id}/restore` with `base_revision`): same revision check as saving (409 on mismatch); saves the current content as `before_restore` first (unless it already equals the latest version); replaces **content** only (the title is kept); trashed documents cannot be restored into (409).
- Routes (all `user_scoped`, with isolation tests): list, read one, create, restore.
- Frontend: "Version history" panel (list, preview, save now, restore with confirmation). An automatic version is requested when a document is opened and at most every 5 minutes after a successful save; one is also requested before an accepted AI change. Failures of automatic versions are silent and never disturb writing.

## Consequences
Storage grows by up to 50 full copies per document (content is limited to 1 MB per save). Search results are unaffected. A restore produces a normal new revision, so other open tabs see a conflict and reload.
