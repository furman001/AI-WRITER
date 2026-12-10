# AI Writer — Architecture Specification v1.0 (Proposed, awaiting approval)

Date: 2026-12-08 · Supersedes the stack assumptions in the earlier SAD v1.0 and Technical Assessment v0.1.
Status: **No code and no ZIP generated yet.** Everything marked **[FINAL]** is my firm recommendation. Everything marked **[APPROVE]** needs your decision.

Contents
1. Final Technology Stack Specification
2. Software Architecture Document (components and relationships)
3. Project Directory Structure
4. Database Entity Relationship Design
5. Database Schema Specification
6. API Architecture and Endpoint Inventory
7. AI Integration Architecture
8. Authentication and Authorization Design
9. Security and Privacy Design
10. Development Roadmap
11. Architecture Decision Records
12. Decisions requiring your approval

---

## 1. Final Technology Stack Specification

### 1.1 Compatibility verdict
Your proposed stack is coherent and every piece works together on Python 3.12. I have not installed anything yet, so exact versions will be pinned by lockfile in Phase 1 and re-checked then. Four items need changes or care, marked ⚠.

| Layer | Choice | Verdict | Notes (simple language) |
|---|---|---|---|
| Frontend | React + TypeScript + Vite | **[FINAL]** | Plain single-page app. No Next.js needed: the app is behind login, so server rendering gives little. |
| Styling/UI | Tailwind CSS + shadcn/ui | **[FINAL]** | shadcn copies components into your repo, so you own the code. Use the current Tailwind version that the shadcn CLI supports at scaffold time. |
| Frontend data | TanStack Query, React Router, React Hook Form + Zod | **[FINAL]** | Standard, small, well supported. Added to your list. |
| API types | OpenAPI → generated TypeScript client (`openapi-typescript`) | **[FINAL]** | FastAPI already produces the contract; generating types means frontend and backend can't silently drift. |
| Editor | Tiptap (open-source core only) | **[FINAL]** | Stores documents as JSON. ⚠ Avoid Tiptap's paid "Pro" extensions so you are not locked into a subscription. |
| Backend | Python 3.12, FastAPI, Pydantic v2 | **[FINAL]** | 3.12 is supported by all libraries below. |
| ORM/migrations | SQLAlchemy 2.x + Alembic | **[FINAL]** | Alembic owns the schema, not the Supabase dashboard. |
| DB driver | Async SQLAlchemy + asyncpg | **[FINAL]** | Most work is waiting on AI APIs, so async fits. ⚠ If you ever use Supabase's "transaction pooler", asyncpg needs prepared-statement caching turned off; I will use a direct or session connection to avoid this. |
| Database | PostgreSQL (managed) | **[APPROVE D1]** | Recommend using Supabase's Postgres too (one vendor, one bill). Alternative: separate managed Postgres. |
| Auth | Supabase Auth | **[FINAL]** with one rule | Browser logs in directly with Supabase; FastAPI only *verifies* the token. Keeping auth behind a small adapter means you could swap providers later. |
| Storage | Supabase Storage, private bucket, behind a `StorageAdapter` | **[FINAL]** | Backend uses a server-only key; the browser never gets storage keys. Swappable for S3-compatible storage. |
| Background jobs | **Not Redis/Celery at first.** Postgres-backed job table + one worker process | **[APPROVE D2]** | See 1.2. |
| DOCX | python-docx (+ small raw-XML helpers for page numbers and table of contents) | **[FINAL]** | python-docx alone can't insert page-number or TOC fields; this is a known gap and is handled with a small helper. |
| PDF generation | WeasyPrint (HTML/CSS → PDF) | **[APPROVE D4]** | Decided by a short test in Phase 9. Alternatives: ReportLab, headless Chromium. |
| PDF reading | pypdf / pdfminer.six or pypdfium2 | **[APPROVE D4]** ⚠ | **Avoid PyMuPDF** for now: it is AGPL-licensed (or paid commercial), which is a real problem once this becomes a commercial SaaS. |
| DOCX reading | python-docx (+ mammoth if HTML fidelity needed) | **[FINAL]** | Decided by import tests. |
| AI SDKs | Official provider SDKs behind our own interface | **[FINAL]** | See section 7. LiteLLM considered, not adopted initially (extra dependency). |
| Logging | structlog + request IDs; Sentry optional | **[FINAL]** | |
| Python tooling | `uv`, ruff, mypy (or pyright), pytest, pytest-asyncio, httpx | **[APPROVE D10]** | `uv` is a fast package manager. |
| Frontend tooling | pnpm, ESLint, Prettier, Vitest, Playwright | **[APPROVE D10]** | |
| Local dev | Docker Compose (local Postgres) | **[FINAL]** | Tests run on a real Postgres, never a fake. |
| CI | GitHub Actions: lint, types, tests, migration check | **[FINAL]** | |
| Containers | One backend Dockerfile (needed for WeasyPrint system libraries) | **[FINAL]** | |

### 1.2 Redis and Celery: not justified at the start
- Celery workers are synchronous; the app is async. Mixing them adds friction (two ways to talk to the database).
- Initial slow work (parse a PDF, export a DOCX, a long AI task) is modest for one user.
- **Recommendation:** define a `JobQueue` interface and a `jobs` table from the start. Implement it with Postgres (`SELECT … FOR UPDATE SKIP LOCKED`) and a separate worker process. Short AI calls (rewrite a paragraph) run directly in the request and stream the answer.
- When the SaaS phase brings real load, swap the implementation to Redis + Celery (or ARQ/Dramatiq) behind the same interface. No feature code changes.
- Trade-off: slightly more code to write now than installing Celery, but one fewer service to run, pay for and debug.

### 1.3 Missing decisions I found
Provider and hosting choices not in your list: AI primary provider (D3), web-search provider for research (D6), hosting (D5), tenancy model (D7), signup policy (D12), multilingual/right-to-left support (D14), OCR (D13). See section 12.

---

## 2. Software Architecture Document

### 2.1 Style
**Modular monolith**: one backend application, one database, domain modules with strict boundaries, plus one worker process running the same code. One deployable artifact, one repo.

### 2.2 System context

```mermaid
flowchart TD
  U[User browser<br/>React + Tiptap] -->|login/signup| SA[Supabase Auth]
  U -->|HTTPS REST + SSE<br/>Bearer JWT| API[FastAPI backend]
  API -->|verify JWT via JWKS| SA
  API --> DB[(PostgreSQL)]
  API --> ST[(Private object storage)]
  API --> AIP[AI provider adapters] --> LLM[LLM APIs]
  API --> RS[Research adapter] --> WEB[Search / web]
  API -->|enqueue| JQ[jobs table]
  W[Worker process] -->|claim jobs| JQ
  W --> DB
  W --> ST
  W --> AIP
```

### 2.3 Domain modules (your 12 domains mapped)

| # | Your domain | Backend module | Frontend feature | Owns |
|---|---|---|---|---|
| 1 | Auth and user management | `auth` | `auth` | JWT verification, current user, profile |
| 2 | Dashboard and workspace | `workspace` | `dashboard` | Recent items, search, aggregation (read-only, owns no tables) |
| 3 | AI writing engine | `ai` | `writing` | Providers, prompts, tasks, usage |
| 4 | Document management | `documents` | `documents` | Documents, folders, templates, trash |
| 5 | Rich-text editor | `revisions` (server side) | `editor` | Versions, edit proposals, conflict handling |
| 6 | AI research | `research` | `research` | Sources, notes, citations |
| 7 | File upload and processing | `files` | `files` | Uploads, extraction, storage |
| 8 | Long-form projects | `projects` | `projects` | Projects, outline, glossary, project context |
| 9 | Document generation and export | `exports` | `exports` | Generation flow, DOCX/PDF/TXT/MD renderers |
| 10 | User settings | `settings` | `settings` | Preferences, AI defaults |
| 11 | Background jobs | `jobs` | (progress UI) | Queue, worker, progress |
| 12 | Subscription and billing | **Not built.** Reserved in design only | none | Future (Phase 12) |

Shared, not domains: `core` (config, errors, logging, security), `infrastructure` (db session, storage adapter, queue).

### 2.4 Layering and dependency rules
```
Router (HTTP only) → Schemas (Pydantic) → Service (business rules) → Repository (SQL) → PostgreSQL
                                          ├→ AI provider interface → LLM
                                          ├→ StorageAdapter → object storage
                                          └→ JobQueue → worker
```
Rules enforced by an import-linter check in CI:
1. Routers contain no business logic.
2. Only repositories write SQL, and **every repository method takes the current user's ID**. There is no "get document by id" without an owner.
3. A module never imports another module's repository or models. It calls the other module's *service* (e.g., `exports` asks `documents` for a document through `DocumentService`).
4. Only `ai/providers/*` imports provider SDKs. Only `infrastructure/storage` knows Supabase Storage. The frontend never calls an AI provider.

### 2.5 How the main flows connect

**A. AI edit of selected text**
Editor → `POST /ai/tasks` (selection, nearby text, options, document revision) → `ai` checks ownership via `documents` → builds a prompt from a versioned template → provider adapter streams the result → output validated against a schema → saved as an `edit_proposal` (not applied) → user previews → `POST /edit-proposals/{id}/accept` → `revisions` checks the document hasn't changed, applies the change, creates a version checkpoint.

**B. Upload and analyze**
Browser asks for an upload → `files` validates type/size, stores the original privately → creates a `process_file` job → worker extracts text and structure into `file_extractions` → progress via `GET /jobs/{id}` → user starts an AI task on the extracted text, producing a *new* document (the original is never modified).

**C. Generate and export**
User fills a document brief → `ai` creates an outline (user edits it) → `ai` generates sections as structured JSON → saved as a normal document → `exports` creates a job → worker converts editor JSON to DOCX/PDF, validates the file, stores it → short-lived download link.

### 2.6 Autosave versus versions (improvement over earlier SAD)
Saving a full version on every keystroke pause would flood the database. Design:
- `documents.content_json` is the **working copy**, updated by autosave. It has a `revision` counter; each save must send the revision it started from. If it differs, the server returns `DOCUMENT_REVISION_CONFLICT`. This prevents two tabs from silently overwriting each other.
- `document_versions` are **immutable checkpoints**, created only on meaningful events: accepting an AI edit, manual "Save version", restoring, importing, exporting, and a throttled periodic checkpoint.

---

## 3. Project Directory Structure

Single repository. No empty placeholder folders: a folder appears only in the phase that puts files in it. The tree below is the **final target**; the foundation ZIP will contain only the Phase 1–2 subset (marked ●).

```
ai-writer/
├── README.md                              ●
├── CLAUDE.md                              ● rules, commands, stack, protected areas
├── .gitignore  .editorconfig              ●
├── docker-compose.yml                     ● local Postgres
├── .github/workflows/ci.yml               ●
├── docs/
│   ├── architecture.md                    ● (this spec, split as needed)
│   ├── database.md  api.md  security.md   ●
│   └── adr/0001-….md … 00NN-….md          ●
│
├── backend/
│   ├── pyproject.toml  uv.lock            ●
│   ├── Dockerfile  .env.example           ●
│   ├── alembic.ini                        ●
│   ├── alembic/{env.py, versions/}        ●
│   ├── app/
│   │   ├── main.py                        ● app factory, router mounting
│   │   ├── core/
│   │   │   ├── config.py                  ● typed settings from env
│   │   │   ├── errors.py                  ● stable error codes + handlers
│   │   │   ├── logging.py  security.py    ● JWT verification, current-user dependency
│   │   │   └── pagination.py  ratelimit.py
│   │   ├── infrastructure/
│   │   │   ├── db.py                      ● async engine/session
│   │   │   ├── storage/{base.py, supabase.py}
│   │   │   └── queue/{base.py, postgres.py}
│   │   ├── modules/
│   │   │   ├── auth/        {router, schemas, service}.py              ●
│   │   │   ├── settings/    {router, schemas, service, repository, models}.py   ●
│   │   │   ├── documents/   {router, schemas, service, repository, models}.py   (Phase 4)
│   │   │   ├── revisions/   {…}.py                                     (Phase 6)
│   │   │   ├── ai/
│   │   │   │   ├── {router, schemas, service, repository, models}.py   (Phase 5)
│   │   │   │   ├── providers/{base.py, anthropic.py, openai.py, registry.py}
│   │   │   │   ├── context.py             bounded context builder
│   │   │   │   └── prompts/{_system.md, rewrite.v1.md, grammar.v1.md, …}
│   │   │   ├── files/       {…}.py + parsers/{pdf.py, docx.py, text.py}  (Phase 7)
│   │   │   ├── projects/    {…}.py                                     (Phase 8)
│   │   │   ├── research/    {…}.py + providers/{base.py, <search>.py}  (Phase 8)
│   │   │   ├── exports/     {…}.py + renderers/{docx.py, pdf.py, text.py}  (Phase 9)
│   │   │   ├── jobs/        {router, service, models, worker.py, handlers.py}  (Phase 7)
│   │   │   └── workspace/   {router, service}.py                       (Phase 3)
│   │   └── __init__.py
│   └── tests/
│       ├── conftest.py                    ● real Postgres fixtures, two test users
│       ├── unit/  integration/  api/      
│       ├── security/                      cross-user access, injection, upload abuse
│       └── fixtures/                      golden sample documents (Phase 9)
│
├── frontend/
│   ├── package.json  pnpm-lock.yaml  vite.config.ts  tsconfig.json   ●
│   ├── tailwind / components.json         ● shadcn config
│   ├── index.html  .env.example           ●
│   ├── src/
│   │   ├── main.tsx                       ●
│   │   ├── app/{router.tsx, providers.tsx, layout/}     ● (shell Phase 3)
│   │   ├── components/ui/                 shadcn components, added as used
│   │   ├── features/
│   │   │   ├── auth/  dashboard/  documents/  editor/  writing/
│   │   │   ├── projects/  files/  research/  exports/  settings/     (per phase)
│   │   ├── lib/{api/client.ts, api/generated.ts, supabase.ts, utils.ts}   ●
│   │   └── styles/globals.css             ●
│   ├── tests/                             Vitest
│   └── e2e/                               Playwright (Phase 10)
│
└── deploy/                                (Phase 11)
    └── {fly.toml | railway.json | …}      per chosen host
```

Each `features/*` folder holds its own components, hooks, API calls and types. Features don't import each other's internals.

---

## 4. Database Entity Relationship Design

Conventions: UUID primary keys; every user-owned table has `owner_id` (the Supabase auth user ID); timestamps in UTC; Alembic is the only schema changer.

```mermaid
erDiagram
  profiles ||--|| user_settings : has
  profiles ||--o{ projects : owns
  profiles ||--o{ documents : owns
  projects ||--o{ folders : contains
  folders ||--o{ folders : parent
  projects ||--o{ documents : groups
  folders ||--o{ documents : holds
  documents ||--o{ document_versions : checkpoints
  documents ||--o{ edit_proposals : receives
  documents ||--o{ ai_tasks : triggers
  ai_tasks ||--o{ ai_usage_events : meters
  ai_tasks ||--o| edit_proposals : produces
  projects ||--o{ outline_nodes : plans
  outline_nodes }o--o| documents : linked_chapter
  projects ||--o{ project_terms : glossary
  profiles ||--o{ files : uploads
  files ||--o| file_extractions : yields
  files }o--o| documents : derived
  projects ||--o{ research_sources : collects
  research_sources ||--o{ research_notes : annotated
  documents ||--o{ citations : cites
  research_sources ||--o{ citations : supports
  documents ||--o{ exports : renders
  profiles ||--o{ jobs : requests
  files ||--o{ jobs : processed_by
  exports ||--o| jobs : generated_by
  profiles ||--o{ audit_events : acts
  document_templates }o--o| profiles : owner_or_system
```

Relationship summary in words: a **user** owns **projects**, **folders**, **documents** and **files**. A **document** has a working copy plus many immutable **versions**, and receives **AI edit proposals** produced by **AI tasks**. **Projects** hold ordered chapter documents, an outline and a glossary used as AI context. **Research sources** attach to projects and are linked to documents through **citations**. **Exports** and **file processing** both run as **jobs**.

---

## 5. Database Schema Specification

Notation: `PK` primary key, `FK` foreign key, `NN` not null, `IDX` index. All tables: `id uuid PK default gen_random_uuid()`, `created_at timestamptz NN default now()`, and `updated_at` where mutable. `owner_id uuid NN` = auth user ID (**no database foreign key into Supabase's `auth` schema**, so Alembic and a future auth swap stay independent; integrity is enforced via `profiles`).

| Table | Columns (beyond id/timestamps) | Constraints / indexes |
|---|---|---|
| **profiles** | `id uuid PK` (= auth user id), `email`, `display_name`, `status` (active/disabled) | Created on first authenticated request (upsert). |
| **user_settings** | `user_id PK/FK profiles`, `default_language`, `default_tone`, `default_ai_model_policy jsonb`, `editor_prefs jsonb`, `export_defaults jsonb` | 1:1 with profile. |
| **projects** | `owner_id FK`, `name NN`, `description`, `kind` (general/manuscript/research), `status`, `writing_prefs jsonb`, `deleted_at` | IDX(owner_id, updated_at). |
| **folders** | `owner_id`, `project_id FK null`, `parent_id FK folders null`, `name NN`, `position` | IDX(owner_id, parent_id); cycle check in service. |
| **documents** | `owner_id`, `project_id null`, `folder_id null`, `title NN`, `doc_type` (essay/report/letter/cv/…), `language`, `content_json jsonb NN`, `plain_text text NN`, `word_count int`, `revision int NN default 1`, `position int null` (chapter order), `source_file_id FK null`, `deleted_at` | IDX(owner_id, updated_at desc); IDX(project_id, position); optional GIN full-text index on `plain_text` later (Phase 3 search). |
| **document_versions** | `document_id FK`, `owner_id`, `version_number int NN`, `content_json jsonb`, `plain_text`, `reason` (manual/ai_accept/restore/import/export/auto), `label`, `created_by` | UNIQUE(document_id, version_number); immutable (no update path in code). |
| **edit_proposals** | `owner_id`, `document_id FK`, `ai_task_id FK`, `base_revision int NN`, `target jsonb` (range/section ids), `original_text`, `proposed_text`, `proposed_json jsonb null`, `change_summary jsonb`, `warnings jsonb`, `status` (pending/accepted/rejected/superseded/expired) | IDX(document_id, status). |
| **ai_tasks** | `owner_id`, `document_id null`, `project_id null`, `task_type`, `status`, `provider`, `model`, `prompt_id`, `prompt_version`, `options jsonb`, `input_chars`, `output_chars`, `error_code`, `latency_ms`, `parent_task_id null` (regenerate) | IDX(owner_id, created_at desc). **No full document text stored by default.** |
| **ai_usage_events** | `owner_id`, `ai_task_id FK`, `provider`, `model`, `input_tokens`, `output_tokens`, `est_cost_micros bigint` | Feeds future billing/quotas; IDX(owner_id, created_at). |
| **outline_nodes** | `owner_id`, `project_id FK`, `parent_id null`, `position`, `title`, `summary`, `document_id FK null`, `status` | Planning structure; chapters link to documents. |
| **project_terms** | `owner_id`, `project_id FK`, `term`, `definition`, `kind` (term/character/place/fact) | UNIQUE(project_id, lower(term)). |
| **files** | `owner_id`, `document_id null`, `project_id null`, `storage_key`, `original_name`, `mime_type`, `detected_type`, `size_bytes`, `sha256`, `status` (uploaded/validating/queued/extracting/ready/failed/deleted), `error_code`, `page_count` | UNIQUE(storage_key); IDX(owner_id, created_at). |
| **file_extractions** | `file_id PK/FK`, `owner_id`, `text`, `structure_json jsonb`, `summary`, `extractor`, `warnings jsonb` | Original file is never modified. |
| **research_sources** | `owner_id`, `project_id null`, `title`, `author`, `publisher`, `url`, `url_normalized`, `published_at null`, `accessed_at`, `source_type`, `excerpt`, `verification_status` (unverified/inspected/unavailable/user_verified), `content_depth` (snippet/abstract/full) | UNIQUE(owner_id, url_normalized) where url not null. Missing metadata stays **null**, never guessed. |
| **research_notes** | `owner_id`, `project_id`, `source_id FK null`, `note`, `quote`, `locator` | |
| **citations** | `owner_id`, `document_id FK`, `source_id FK`, `style`, `locator`, `claim_text`, `rendered_text` | Links claim → source. |
| **document_templates** | `owner_id null` (null = built-in), `name`, `doc_type`, `structure_json`, `formatting_json` | Built-ins seeded by migration. |
| **jobs** | `owner_id`, `job_type`, `status` (queued/running/succeeded/failed/cancelled), `payload jsonb`, `result jsonb`, `progress smallint`, `attempts`, `max_attempts`, `run_after`, `locked_at`, `locked_by`, `idempotency_key null`, `error_code` | IDX(status, run_after); UNIQUE(owner_id, idempotency_key). |
| **exports** | `owner_id`, `document_id FK`, `version_id FK`, `format` (docx/pdf/txt/md), `formatting_json`, `storage_key`, `status`, `job_id FK`, `size_bytes` | |
| **audit_events** | `actor_id`, `resource_type`, `resource_id`, `action`, `metadata jsonb`, `request_id` | Append-only. No document text. |

Not created in release 1 (documented for Phase 12): `subscriptions`, `plans`, `workspaces`/`memberships`, `api_keys`.

Data-protection rules:
- **Row Level Security on every table**, with **no policies** for Supabase's public roles. Reason: Supabase automatically exposes tables through its own data API. Without RLS a leaked public key could read everything. The backend connects with a privileged role, so ownership is enforced in repositories and tested (defense in depth, two independent layers).
- Soft delete (`deleted_at`) for documents/projects (a trash bin); a scheduled job purges after a retention period **[APPROVE D15]**.
- Deleting a user must remove rows, stored files and exports; a `purge_user` job does it.

---

## 6. API Architecture and Endpoint Inventory

Principles: REST + JSON under `/api/v1`; Server-Sent Events (SSE) for streaming AI output; cursor pagination; stable error codes; `Idempotency-Key` header on creates that cost money or time; all routes require a valid bearer token except health.

Response: `{ "data": …, "meta": { "request_id": … } }`. Error: `{ "error": { "code", "message", "request_id", "details?" } }`.
Codes: `VALIDATION_ERROR, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, RATE_LIMITED, QUOTA_EXCEEDED, AI_PROVIDER_UNAVAILABLE, AI_OUTPUT_INVALID, DOCUMENT_REVISION_CONFLICT, FILE_UNSUPPORTED, FILE_TOO_LARGE, FILE_CORRUPT, PROCESSING_FAILED, EXPORT_FAILED, INTERNAL_ERROR`. (`FORBIDDEN` on another user's resource is returned as `NOT_FOUND` to avoid leaking existence.)

| Module | Endpoints | Phase |
|---|---|---|
| health | `GET /healthz`, `GET /readyz` | 1 |
| auth | `GET /me` (creates profile on first call), `DELETE /me` (account deletion job) | 2 |
| settings | `GET/PATCH /settings` | 2 |
| workspace | `GET /workspace/dashboard`, `GET /workspace/search?q=` | 3 |
| documents | `POST/GET /documents`, `GET/PATCH/DELETE /documents/{id}`, `PUT /documents/{id}/content` (autosave, requires `revision`), `POST /documents/{id}/restore` (from trash), `GET /templates` | 4 |
| folders | `POST/GET /folders`, `PATCH/DELETE /folders/{id}` | 4 |
| ai | `POST /ai/tasks` (SSE or JSON), `GET /ai/tasks/{id}`, `POST /ai/tasks/{id}/regenerate`, `GET /ai/capabilities` (tasks, tones, languages, enabled models), `GET /ai/usage` | 5 |
| revisions | `GET /documents/{id}/versions`, `POST /documents/{id}/versions` (manual checkpoint), `GET /documents/{id}/versions/{n}`, `POST /documents/{id}/versions/{n}/restore`, `GET /documents/{id}/edit-proposals`, `POST /edit-proposals/{id}/accept`, `POST /edit-proposals/{id}/reject` | 6 |
| files | `POST /files/upload-sessions`, `POST /files/{id}/complete`, `GET /files`, `GET /files/{id}`, `GET /files/{id}/extraction`, `GET /files/{id}/download-url`, `DELETE /files/{id}`, `POST /files/compare`, `POST /files/merge` | 7 |
| jobs | `GET /jobs/{id}`, `GET /jobs/{id}/events` (SSE), `POST /jobs/{id}/cancel` | 7 |
| projects | `POST/GET /projects`, `GET/PATCH/DELETE /projects/{id}`, `GET/PUT /projects/{id}/outline`, `GET/POST/PATCH/DELETE /projects/{id}/terms`, `POST /projects/{id}/chapters` (create/reorder), `POST /projects/{id}/context/refresh` | 8 |
| research | `POST /research/search`, `POST/GET /research/sources`, `PATCH/DELETE /research/sources/{id}`, `POST /research/sources/{id}/inspect`, `POST/GET /research/notes`, `POST/GET/DELETE /documents/{id}/citations`, `POST /documents/{id}/bibliography` | 8 |
| exports | `POST /documents/{id}/generate` (brief → outline), `POST /documents/{id}/exports`, `GET /exports/{id}`, `GET /exports/{id}/download-url` | 9 |

OpenAPI is generated by FastAPI and committed; the frontend client is generated from it in CI.

---

## 7. AI Integration Architecture

### 7.1 Provider independence
```python
class LLMProvider(Protocol):
    name: str
    async def complete(self, req: LLMRequest) -> LLMResponse: ...
    def stream(self, req: LLMRequest) -> AsyncIterator[LLMChunk]: ...
    async def complete_structured(self, req: LLMRequest, schema: type[BaseModel]) -> LLMStructured: ...
    capabilities: ProviderCapabilities   # structured output, streaming, max context, languages
```
- `LLMRequest` is our own neutral shape (system, messages, max tokens, temperature, timeout). Each provider file translates to/from its SDK. Adding a provider = one new file plus one registry line.
- A **model policy** maps each task to a provider/model (e.g., grammar → small fast model, long-form → larger model), stored in config and overridable per user later.
- Provider keys live only in server environment variables. Per-user "bring your own key" is a future option (keys would be encrypted at rest).

### 7.2 Task pipeline
`authenticate → authorize document → validate input and size limits → resolve task/model/prompt version → build bounded context → wrap untrusted text in clearly marked data blocks → call provider (timeout, bounded retries with backoff) → parse structured output → validate schema and rules (e.g., output not empty, language correct, nothing outside selection) → store task + proposal → return/stream`.

### 7.3 Prompts
- Files in `modules/ai/prompts/`, one per task and version (`rewrite.v1.md`), with a header declaring the output schema name. Prompt version is recorded on every task.
- Fixed layout: **system policy** (trusted) → **task instructions** (trusted) → **user options** → **document/source content** (untrusted, delimited). Content inside the untrusted block is never treated as instructions.
- A regression set of sample inputs (normal, multilingual, malformed, adversarial) runs in CI against a mock provider, and on demand against real providers.

### 7.4 Structured output
Each task has a Pydantic result model (`RewriteResult{replacement_text, change_summary[], warnings[]}`). Preferred path: provider-native structured output/tool-use; fallback: JSON mode plus validation. One automatic repair retry, then `AI_OUTPUT_INVALID`. Streaming is used for the text preview; the final validated result is what gets saved.

### 7.5 Context and long documents
Bounded context builder: selection → neighbouring paragraphs → section → project summary/glossary/outline. For documents too large for one request: process by section in batches, keep running chapter summaries and glossary in `outline_nodes` / `project_terms`, then run a consistency pass. Vector search/embeddings are **deferred** until simple retrieval proves insufficient (pgvector is available in Supabase if needed).

### 7.6 Safety and cost
Never let model output trigger writes, tool calls or file operations; the only write path is the user pressing Accept. Per-user rate limits and a daily token budget (config) protect against runaway cost; usage is recorded in `ai_usage_events`. Don't log prompts or completions by default.

### 7.7 Research integrity
Research goes through a `SearchProvider` interface (D6). The AI may only cite sources that exist in `research_sources` (real URL fetched or retrieved). Citation text is rendered from stored metadata, not generated by the model. `content_depth` records whether only a snippet was seen, and the UI must not imply more.

---

## 8. Authentication and Authorization Design

### 8.1 Flow
1. Browser uses `supabase-js` to sign up / sign in (email+password; magic link optional; OAuth optional). It receives a short-lived **access token (JWT)**.
2. Browser sends `Authorization: Bearer <token>` to FastAPI.
3. FastAPI verifies the signature against Supabase's published signing keys (JWKS, cached), checks issuer, audience, expiry. It never calls Supabase on every request.
4. A dependency produces a `Principal(user_id, email)`. On first call the profile row is created.
5. The service and repository layers receive the `Principal`; every query filters by `owner_id = principal.user_id`.

### 8.2 Authorization
- **Release 1:** one role (owner). A resource is accessible only if `owner_id` matches. Missing or foreign resources both return 404.
- **Admin/service operations** (workers) run as system with explicit `owner_id` from the job row and never accept a user from the payload without checking the job's owner.
- **Future:** add `workspaces` and `memberships`, change the `Principal` to carry `workspace_id` and role, and replace `owner_id = X` with a `can(principal, action, resource)` policy function. All access already goes through repositories, so the change is localized. (Decision D7.)

### 8.3 Controls
- **Signups:** for the personal phase, disable public signup in Supabase (or allow-list your email) **[APPROVE D12]**. Otherwise anyone who finds the URL can create an account and spend your AI budget.
- Rate-limit login-adjacent and AI endpoints; email verification on; short token lifetime with refresh handled by supabase-js.
- The Supabase **service-role key** exists only in backend/worker environment, never in the frontend, never in git.
- Account deletion removes data (job `purge_user`) and the Supabase auth user.
- Auth sits behind `core/security.py` so another JWT provider can be substituted.

### 8.4 Tests
Two test users A and B: B can't list, read, update, delete, export, download, or attach AI tasks to A's resources, via every endpoint. This suite is generated from the endpoint inventory and runs in CI.

---

## 9. Security and Privacy Design

**Application**
- HTTPS everywhere; strict CORS allow-list; security headers; request size limits; Pydantic validation on all input.
- Secrets in environment variables; `.env` ignored; `.env.example` committed; secret scanning in CI.
- Rate limiting per user and per IP (in-process/DB-backed at first, Redis later).
- Protection against XSS: Tiptap content is JSON and rendered by the editor schema; any HTML (e.g., for PDF export) is generated server-side from sanitized JSON, never from raw user HTML. SSRF: the research fetcher blocks private/internal addresses and limits redirects and size.
- No stack traces or internal errors to clients; logs contain IDs, status, timing, sizes — **never document text or prompts** by default.

**Files**
- Allow-listed extensions plus content-signature check; size, page-count, extracted-text and processing-time limits (all configurable); reject encrypted/corrupt files; random storage keys (no user-controlled paths); private bucket; short-lived signed URLs; parsers run in the worker with time and memory limits; originals preserved; temp files cleaned.
- Malware scanning is optional (D13-ish); for a personal release, strict type allow-listing is the baseline.

**AI-specific**
- Uploaded files and web pages are untrusted data (prompt-injection defense, section 7.3).
- Model output never triggers actions; outputs are schema-validated and shown for approval.
- Send providers only the context needed; document in settings which provider processes the text; prefer provider settings that do not train on API data (verify per provider at D3).

**Privacy**
- Retention periods for trash, versions, exports and uploads are configurable **[APPROVE D15]**; user can delete documents/files/account; deletion propagates to storage and exports. Backups age out on the provider's schedule (documented, not promised as instant).
- Audit events for sign-in-adjacent actions, deletes, exports, file downloads.

**Supabase-specific:** RLS enabled on all tables with no public policies; Storage bucket private with no public policies; only backend holds the service key.

---

## 10. Development Roadmap

Adjusted from your list where dependencies required it (changes in bold). Sizes: S ≈ a few sessions, M ≈ 1–2 weeks part-time, L ≈ several weeks.

| Phase | Scope | Exit criteria | Size |
|---|---|---|---|
| **0. Architecture and planning** | This spec approved; ADRs recorded; decisions D1–D15 closed | Approved spec | S |
| **1. Foundation and environment** | Repo, backend/frontend scaffolds, Docker Compose Postgres, config, error contract, logging, CI, `CLAUDE.md`, health endpoints | `make`-style commands run; CI green on empty app | S–M |
| **2. Database and authentication** | Alembic baseline, profiles/settings, RLS rules, Supabase Auth, JWT verification, signup policy, **cross-user test harness** | Login works; `/me` works; isolation tests pass | M |
| **3. Frontend shell and dashboard** | Routing, layout, auth screens, dashboard on real data, generated API client, loading/empty/error states | Navigable authenticated app | M |
| **4. Core document management** | Documents, folders, trash, templates list, autosave endpoint with revision conflicts, search | Create/edit/save/delete documents with ownership | M |
| **5. AI writing engine** | Provider interface + first provider, prompt registry, structured output, WR tasks on plain text, streaming, usage metering | Tasks return validated proposals; never auto-apply | M–L |
| **6. Editor and revisions** | Tiptap integration, selection-scoped AI actions, preview/accept/reject/regenerate, version history/restore, **basic TXT/Markdown export** | Edits touch only the selection; recovery works | L |
| **7. File upload and processing** | **Job framework first**, private upload, validation, extraction, summaries, compare/merge | Originals preserved; progress visible | M–L |
| **8. Research and long-form** | Search provider, sources/notes/citations, projects, outline, glossary, chapter context | Every cited claim links to an inspectable source | L |
| **9. Document generation and export** | Brief → outline → sections; templates; DOCX and PDF (renderer spike first); golden-file tests | Representative documents export correctly | L |
| **10. Testing, security, optimization** | E2E (Playwright), security suite, accessibility, performance, backup/restore drill (*security tests also run continuously from Phase 2*) | Release checklist passes | M |
| **11. Deployment** | Staging + production, secrets, monitoring, rollback, runbook | Live personal deployment | S–M |
| **12. SaaS expansion** | Workspaces/memberships, authorization policy, billing/subscriptions, quotas, Redis/Celery swap, admin tooling, legal/privacy pages | Separate plan, written when reached | L |

**Why the order changed:** the job framework moved to the start of Phase 7 (first real need); basic text export moved into Phase 6 so the editor is usable end-to-end earlier; the DOCX/PDF renderer choice is tested by a short spike *before* Phase 9 work.

**First three tasks after approval:** (1) Phase 1 foundation ZIP; (2) Phase 2 database and auth; (3) Phase 3 shell with generated API client.

---

## 11. Architecture Decision Records

Format: Context → Decision → Consequences. Status: Accepted-pending = included in this approval request.

| ADR | Decision | Status |
|---|---|---|
| 0001 | Modular monolith, not microservices | Recommended |
| 0002 | React + TS + Vite SPA; Tailwind + shadcn/ui; TanStack Query | Recommended |
| 0003 | FastAPI + Pydantic v2 on Python 3.12 | Recommended |
| 0004 | Async SQLAlchemy + asyncpg; Alembic owns the schema | Recommended |
| 0005 | PostgreSQL hosting (Supabase Postgres vs separate) | **Needs approval (D1)** |
| 0006 | Supabase Auth; backend only verifies JWT via JWKS; auth behind an adapter | Recommended |
| 0007 | Ownership enforced in repositories + RLS deny-all as second layer; `owner_id` on every table | Recommended |
| 0008 | Tenancy: `owner_id` now, workspaces later | **Needs approval (D7)** |
| 0009 | Private object storage behind `StorageAdapter` | Recommended |
| 0010 | Job system: Postgres-backed now, Celery/Redis later behind `JobQueue` | **Needs approval (D2)** |
| 0011 | Tiptap open-source core; ProseMirror JSON is canonical; HTML only derived | Recommended |
| 0012 | Working copy with revision counter + immutable version checkpoints (not a version per autosave) | Recommended |
| 0013 | Provider-neutral AI interface, own thin adapters, official SDKs; LiteLLM not adopted initially | Recommended |
| 0014 | Versioned prompts in repo; structured output validated with Pydantic | Recommended |
| 0015 | AI output is a proposal; accept is the only write path | Recommended |
| 0016 | PDF reading library choice (avoid AGPL PyMuPDF) and PDF generation renderer | **Needs approval (D4)** |
| 0017 | DOCX via python-docx plus raw-XML helpers for fields (TOC, page numbers) | Recommended |
| 0018 | Research via `SearchProvider`; citations rendered only from stored source metadata | Recommended (provider D6) |
| 0019 | Billing excluded from release 1; usage metered from day one | Recommended |
| 0020 | OpenAPI as contract; generated TypeScript client | Recommended |
| 0021 | Signup policy for personal phase | **Needs approval (D12)** |

---

## 12. Decisions requiring your approval

Each has my recommendation; reply "approve all recommendations" or list changes.

| ID | Decision | Recommendation | Alternative and trade-off |
|---|---|---|---|
| D1 | Where does PostgreSQL live? | Supabase Postgres (same vendor as auth/storage) | Separate managed Postgres (Neon, Railway…): independent of Supabase, but two vendors to manage. |
| D2 | Job queue | Postgres-backed worker now; Celery+Redis in Phase 12 | Celery+Redis now: standard but sync/async friction and an extra paid service. |
| D3 | Primary AI provider and model(s) | Name one to start (I'd build the interface so a second is a one-file add) | Needs your cost/privacy preference. Which provider and API key do you have? |
| D4 | PDF libraries | Read: pypdf/pdfminer or pypdfium2; write: WeasyPrint; decided by a Phase 9 spike | PyMuPDF is best-in-class but AGPL; only acceptable if you buy a commercial license or stay private. |
| D5 | Hosting | Frontend on a static host (Vercel/Cloudflare Pages/Netlify); backend + worker as Docker containers on Fly.io, Railway or Render | Which do you prefer or already use? |
| D6 | Web search provider for research | Pick in Phase 8 (Tavily, Brave Search API, Exa or similar) | Needs budget input; no choice needed to start Phases 1–7. |
| D7 | Tenancy model | `owner_id` now, add workspaces in Phase 12 | Personal workspace per user from day one: easier SaaS later, more code now. |
| D8 | Sync vs async DB access | Async (asyncpg) | Sync is simpler to debug but blocks while waiting on slow AI calls. |
| D9 | Local development database | Docker Compose Postgres (+ a Supabase cloud project for auth in dev) | Supabase local stack: closer to production but heavy. Requires Docker Desktop. |
| D10 | Package managers/tooling | uv (Python), pnpm (frontend), ruff, mypy, ESLint, Prettier | npm/pip are fine but slower/less reproducible. |
| D11 | Autosave/version model | Working copy + checkpoints (section 2.6) | Version per save: simpler, much more storage. |
| D12 | Signup policy | Disable public signup (or email allow-list) until SaaS launch | Open signup: needs quotas and abuse controls first. |
| D13 | OCR for scanned PDFs | Not in release 1; revisit in Phase 7 | Tesseract adds a system dependency and accuracy limits. |
| D14 | Multilingual/right-to-left | Decide now which languages must work in the editor, PDF and DOCX export (fonts, text direction). | Retrofitting RTL or non-Latin fonts into exports later is costly; tell me required languages. |
| D15 | Retention defaults | Trash 30 days; versions kept indefinitely for now; export files expire after 7 days; uploads kept until deleted | Adjust to taste. |

**Next step after approval:** I generate the Phase 1–2 foundation ZIP (repo scaffold, backend + frontend skeletons, Docker Compose, CI, docs, ADRs, `CLAUDE.md`, `.env.example`) and tell you how to run it in VS Code. No application features until you approve that foundation.
