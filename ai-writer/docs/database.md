# Database Design, Validation and Migration Strategy

Phase 1 creates **no tables**: it provides the async engine, the declarative base with a
constraint naming convention, reusable mixins, and an Alembic baseline (`0001`). This document
records the validated design that Phases 2 to 9 implement. It fixes inconsistencies found in
Architecture Specification v1.0.

## 1. Corrections to the v1.0 schema

| # | Problem in v1.0 | Resolution |
|---|---|---|
| 1 | **Circular reference**: `files.document_id -> documents` and `documents.source_file_id -> files`. Circular FKs complicate inserts, deletes and migrations. | Keep only `documents.source_file_id -> files(id) ON DELETE SET NULL`. Drop `files.document_id`; the link is one-directional. |
| 2 | **Nothing prevented cross-owner references.** A row owned by A could reference a document owned by B (`owner_id` on the child was independent of the parent's). | **Composite foreign keys**: every owned parent gets `UNIQUE (id, owner_id)`; every owned child references `(parent_id, owner_id)`. The database then rejects cross-owner links even through a privileged connection. |
| 3 | `exports.version_id` and `exports.document_id` could disagree (a version of another document). | `UNIQUE (id, document_id)` on `document_versions`; `exports` references `(version_id, document_id)`. |
| 4 | `citations.source_id` could point at another user's source. | Composite FK `(source_id, owner_id) -> research_sources(id, owner_id)`. |
| 5 | `folders.parent_id` could cross projects or owners. | Composite FK `(parent_id, owner_id)`; project consistency and cycle prevention in the service layer (tested). |
| 6 | Error code naming: SAD used `DOCUMENT_VERSION_CONFLICT`, v1.0 used `DOCUMENT_REVISION_CONFLICT`. | One name: **`DOCUMENT_REVISION_CONFLICT`** (the autosave `revision` counter). |
| 7 | Job queue lacked crash recovery: a worker that dies leaves a job `running` forever. | Add `lease_expires_at`; claim jobs with `FOR UPDATE SKIP LOCKED`; expired leases are re-queued (section 5). |
| 8 | `audit_events.actor_id` would block user deletion if it were a foreign key. | No FK on `actor_id`; audit rows outlive the user by design. |
| 9 | Delete behaviour unspecified. | Explicit `ON DELETE` rules (section 3). |
| 10 | Document language/direction not modelled (Urdu is a required language). | `documents.language` and `documents.text_direction` (`ltr`/`rtl`/`auto`); `user_settings.ui_language`. |

## 2. Foreign-key and ownership matrix (target schema, Phases 2-9)

`owner_id` references `profiles(id)` on every owned table (ON DELETE CASCADE, used only by the
audited `purge_user` job). "Composite" means `(col, owner_id)` against `UNIQUE (id, owner_id)`.

| Child | References | Composite | ON DELETE |
|---|---|---|---|
| user_settings.user_id | profiles.id | n/a (1:1 key) | CASCADE |
| projects.owner_id | profiles.id | n/a | CASCADE |
| folders.project_id | projects | yes | CASCADE |
| folders.parent_id | folders | yes | CASCADE |
| documents.project_id | projects | yes | SET NULL |
| documents.folder_id | folders | yes | SET NULL |
| documents.source_file_id | files | yes | SET NULL |
| document_versions.document_id | documents | yes | CASCADE |
| edit_proposals.document_id | documents | yes | CASCADE |
| edit_proposals.ai_task_id | ai_tasks | yes | SET NULL |
| ai_tasks.document_id / project_id | documents / projects | yes | SET NULL |
| ai_usage_events.ai_task_id | ai_tasks | yes | CASCADE |
| outline_nodes.project_id | projects | yes | CASCADE |
| outline_nodes.document_id | documents | yes | SET NULL |
| project_terms.project_id | projects | yes | CASCADE |
| files.project_id | projects | yes | SET NULL |
| file_extractions.file_id | files | yes | CASCADE |
| research_sources.project_id | projects | yes | SET NULL |
| research_notes.source_id | research_sources | yes | CASCADE |
| citations.document_id | documents | yes | CASCADE |
| citations.source_id | research_sources | yes | RESTRICT |
| exports.document_id / version_id | documents / document_versions | yes | CASCADE |
| exports.job_id | jobs | yes | SET NULL |
| jobs.owner_id | profiles.id | n/a | CASCADE |

Rules of thumb: deleting a document removes its versions, proposals, citations and exports
(files in storage are removed by a job); deleting a project keeps documents (moved out of the
project); a source cannot be deleted while a citation uses it.

## 3. Constraints and indexes

- UUID primary keys (`gen_random_uuid()`), `created_at`/`updated_at` (timezone-aware).
- `documents.revision int NOT NULL DEFAULT 1` (optimistic locking for autosave).
- `document_versions`: `UNIQUE (document_id, version_number)`; insert + `current` pointer updated in one transaction; rows are never updated.
- `jobs`: `UNIQUE (owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL`; index on `(status, run_after)` for claiming.
- `research_sources`: partial unique `(owner_id, url_normalized) WHERE url IS NOT NULL`.
- Indexes: `(owner_id, updated_at DESC)` on list tables; FK columns; GIN full-text on `documents.plain_text` only when search requires it.
- CHECK constraints for enumerations (status, format) via native CHECK, named by the convention, so adding a value is a simple migration.

## 4. Migration strategy

1. **Alembic is the only way the schema changes.** Never edit the database by hand or in the
   Supabase dashboard (the dashboard may be used to read).
2. One linear history (a test asserts a single head). Names follow the naming convention in
   `app/infrastructure/db/base.py`, so constraints can be dropped by predictable names.
3. Autogenerate is a starting point: review every generated migration (it misses renames,
   check constraints and data migrations).
4. **Expand/contract** for production safety: add nullable column, deploy code that writes both,
   backfill, deploy code that reads new, then drop the old column in a later release.
   Migrations must be backward-compatible with the previous application version.
5. Production runs forward migrations only; `downgrade` exists for development.
6. Migrations run as a separate release step with a **direct or session-mode connection**
   (never the transaction pooler), using the owner role.
7. CI applies `alembic upgrade head` to an empty database on every change; the test suite also
   performs an upgrade/downgrade round trip on the test database.
8. Phase 1 revision `0001` is an empty baseline so `upgrade head` works on a fresh database.

## 5. Background job reliability (PostgreSQL-backed, Phase 7)

- **Claim**: `SELECT ... WHERE status='queued' AND run_after <= now() ORDER BY run_after FOR UPDATE SKIP LOCKED LIMIT 1`, then set `status='running'`, `locked_by`, `lease_expires_at = now() + lease`.
- **Lease and heartbeat**: long jobs extend `lease_expires_at`; a reaper re-queues `running` jobs whose lease expired (worker crash).
- **Retries**: `attempts`/`max_attempts`, exponential backoff by advancing `run_after`; after the limit the job is `failed` with a safe `error_code` (dead-letter by status).
- **Idempotency**: `idempotency_key` per owner prevents duplicate exports/uploads; handlers must be safe to run twice (write results under deterministic keys, check before creating).
- **Isolation**: payloads contain IDs, never document text; the handler loads data using the job's `owner_id`.
- **Observability**: queue depth, wait time, failure rate (Phase 10).
- Swap to Redis/Celery later behind the same `JobQueue` interface.

## 6. Async connection handling and Supabase

| Connection | Use | Notes |
|---|---|---|
| Local Docker | Development and tests | `postgresql+asyncpg://...@127.0.0.1:5433/...` |
| Supabase **session pooler** (IPv4, port 5432 on the pooler host) | API, worker and migrations | Recommended default: supports prepared statements and `SELECT ... FOR UPDATE SKIP LOCKED`. |
| Supabase **direct** connection | Migrations if your network supports IPv6 | Direct hosts are IPv6-only unless the paid IPv4 add-on is enabled. |
| Supabase **transaction pooler** (port 6543) | Avoid | asyncpg prepared statements break unless disabled; not used for migrations. |

- `DATABASE_URL` accepts `postgres://` and `postgresql://` URLs as copied from Supabase; the app
  converts them to the asyncpg driver and translates `sslmode=` to asyncpg's `ssl=`.
- The pool is sized by `DB_POOL_SIZE`/`DB_MAX_OVERFLOW`; keep the sum of all app and worker
  pools below the plan's connection limit. `pool_pre_ping` discards dead connections.
- Services use explicit transactions (`async with session.begin():`); sessions never autocommit.
- **Not tested here**: connecting to a real Supabase project (no credentials in the build
  environment). This is verified manually in Phase 2.

## 7. Implemented tables

- Phase 2: `profiles`, `user_settings`.
- Phase 3 (migration `0003`): `documents` (owner, title, JSONB content, revision, `deleted_at`),
  index on `(owner_id, deleted_at, updated_at)`, `unique (id, owner_id)` for future child tables.
- Phase 4 (migration `0004`): `documents.text_content` (plain text of the content, written on every
  save, back-filled for existing rows). Search uses `ILIKE`, which is fine at personal scale;
  a trigram index can be added later if the collection grows large.
- Phase 4 (migration `0005`): `folders` (owner, name; unique `(id, owner_id)` and
  `(owner_id, name)`), `documents.folder_id` with composite foreign key
  `(folder_id, owner_id) -> folders (id, owner_id) ON DELETE SET NULL (folder_id)`
  (PostgreSQL 15+), index `(owner_id, folder_id)`.

## document_versions (migration 0006)

Saved copies of a document (title, JSONB content, plain text, reason, time). Owner-scoped like every
table; composite FK `(document_id, owner_id)` with `ON DELETE CASCADE`; index on
`(owner_id, document_id, created_at)`; latest 50 per document are kept. See ADR 0026.

## files and jobs (migration 0007)

`files`: metadata of uploaded originals (name for display, kind, size, sha256, server-made
`storage_key`, status, error code, page count). Composite FK `(document_id, owner_id)` to
`documents` with `ON DELETE SET NULL (document_id)`. `jobs`: the queue (see ADR 0029), composite FK
`(file_id, owner_id)` to `files` with `ON DELETE CASCADE`, index on `(status, run_after)`.

## images (migration 0008)

Metadata of pictures used in documents: sniffed `content_type` (png, jpeg, webp, gif only), size,
sha256 and the server-made `storage_key`. Owner-scoped (`owner_id` to `profiles`, `ON DELETE
CASCADE`), unique `(id, owner_id)`, index on `(owner_id, created_at)`. Documents refer to a picture
by id inside their JSON content; there is no foreign key from a document to an image, so deleting a
document leaves its pictures. A sweep in the worker removes pictures that no document, trashed
document or saved version uses (ADR 0033; no schema change). See also ADR 0030.

## files: picture kind and OCR state (migration 0009)

`files.kind` also allows `image`, and `files.status` also allows `needs_ocr` ("waiting for the owner
to ask for AI reading"; `error_code` then holds `NO_TEXT` or the last `OCR_*` failure). Job kind
`ocr_file` is used for OCR. See ADR 0031.
