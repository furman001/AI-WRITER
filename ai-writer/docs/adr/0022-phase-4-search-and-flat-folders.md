# ADR 0022: Phase 4 search, duplicate and flat folders

**Status:** Accepted

## Context
After documents and the basic editor (ADR 0021) the owner chose search, sort and duplicate first,
then folders. For folders the owner chose: one level only, and deleting a folder keeps its
documents.

## Decision
- **Search**: `documents.text_content` holds the plain text of the content (written on every save,
  back-filled by migration 0004). `GET /documents?q=` matches title or text with `ILIKE`;
  `%`, `_` and `\` are escaped so they match literally. No new dependency, no trigram index yet.
- **Sort**: `sort=updated|created|title`. **Duplicate**: `POST /documents/{id}/duplicate`.
- **Folders** (module `folders`, migration 0005): table `folders` (owner, name up to 100
  characters, unique per owner; the service also compares ignoring case). `documents.folder_id`
  references `folders (id, owner_id)` with a composite key, so a document can never sit in
  another user's folder. The key is `ON DELETE SET NULL (folder_id)` (PostgreSQL 15 or newer), so
  deleting a folder only clears `folder_id`.
- Moving is `PUT /documents/{id}/folder`. It is not an edit: it does not change the revision or
  the "last edited" time, so it never conflicts with autosave.
- A folder that is missing or belongs to someone else answers `404`, like a missing document.

## Consequences
Folders cannot nest (can be added later by a `parent_id`). Search is a scan of the owner's
documents, fine at personal scale. Requires PostgreSQL 15+ (Docker uses 16; Supabase is 15+).
