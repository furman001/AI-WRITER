# Architecture

AI Writer is a **modular monolith**: one FastAPI backend, one PostgreSQL database and one React
single-page app. Domain modules have strict boundaries; heavy work will later run in a worker
process that uses the same code. Personal use first, SaaS-ready (ownership and isolation are
designed in from the start; billing and team features are not built).

Related documents: [security.md](security.md) · [database.md](database.md) ·
[development-roadmap.md](development-roadmap.md) · [adr/](adr/README.md)

## 1. Technology stack (final)

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript (6.x), Vite, Tailwind CSS 4, shadcn/ui-style components (Radix primitives, cva, lucide), React Router, TanStack Query, React Hook Form + Zod, i18next + react-i18next, Tiptap (foundation only) |
| Backend | Python 3.12, FastAPI, Pydantic v2 (+ pydantic-settings), structlog |
| Database | PostgreSQL 16 (Docker locally; Supabase Postgres in the cloud), SQLAlchemy 2 async + asyncpg, Alembic |
| Auth (Phase 2) | Supabase Auth; the backend only verifies the JWT |
| Storage (Phase 7) | Supabase private bucket behind a `StorageAdapter` |
| Jobs (Phase 7) | PostgreSQL-backed queue + worker process; Redis/Celery only at SaaS scale |
| Documents (Phase 9) | python-docx (DOCX), WeasyPrint (PDF, subject to a rendering test), pypdf (PDF reading). PyMuPDF is avoided (AGPL). |
| Tooling | uv, pnpm, Ruff, mypy, pytest, ESLint, Prettier, Vitest, Playwright, GitHub Actions |

## 2. Components and how they relate

```mermaid
flowchart TD
  U[Browser: React SPA] -->|HTTPS JSON /api/v1| API[FastAPI app]
  U -.->|sign in, Phase 2| SA[Supabase Auth]
  API -.->|verify JWT via JWKS, Phase 2| SA
  API --> MOD[Domain modules]
  MOD --> INF[Infrastructure adapters]
  INF --> DB[(PostgreSQL)]
  INF -.-> ST[(Private storage, Phase 7)]
  INF -.-> AI[AI provider adapters, Phase 5]
  W[Worker process, Phase 7] --> INF
```

Solid lines exist in Phase 1; dotted lines arrive in later phases.

### Backend layers (enforced by `tests/test_architecture.py`)

```
api  ──▶  modules  ──▶  infrastructure  ──▶  core
HTTP      use cases      adapters (DB,        config, errors,
routers   + schemas      storage, AI, queue)  logging, security
```

| Package | Responsibility | May import |
|---|---|---|
| `app/core` | Settings, error types and handlers, logging, request IDs, security headers, shared response schemas | nothing else in `app` |
| `app/infrastructure` | Database engine/session, declarative base, mixins (later: storage, queue, AI providers) | `core` |
| `app/modules/<name>` | Business rules of one domain: `schemas.py`, `service.py` (later `repository.py`, `models.py`) | `core`, `infrastructure`, itself only |
| `app/api` | HTTP only: routers (`api/v1/*.py`), request-scoped dependencies (`deps.py`) | everything below |
| `app/main.py` | Application factory; wires settings, middleware, routers | everything |

A module never imports another module; cross-module calls will go through service interfaces.
Routers contain no business logic. Only repositories (Phase 2+) write SQL, and every repository
method takes the current principal (see security.md).

Phase 1 modules: `health` (liveness/readiness) and `workspace` (application overview). The
planned domains map to modules as the roadmap reaches them: `auth`, `settings`, `documents`,
`revisions`, `ai`, `files`, `projects`, `research`, `exports`, `jobs`. Billing is **not**
scaffolded; usage metering (`ai_usage_events`) is designed in so billing can be added in Phase 12.

### Request lifecycle

1. `SecurityHeadersMiddleware` adds headers; `RequestContextMiddleware` assigns/propagates
   `X-Request-ID` and logs one structured line per request; `CORSMiddleware` handles preflight.
2. The router calls a service; services raise `AppError` subclasses.
3. Handlers turn every failure into the error envelope (no stack traces, no echoed input).

### API conventions

- Prefix `/api/v1`. Success: `{"data": ..., "meta": {"request_id": "..."}}`.
  Error: `{"error": {"code", "message", "request_id", "details?"}}`.
- Stable codes today: `VALIDATION_ERROR`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `SERVICE_UNAVAILABLE`,
  `INTERNAL_ERROR` (plus generic HTTP codes). Planned: `UNAUTHORIZED`, `RATE_LIMITED`,
  `DOCUMENT_REVISION_CONFLICT`, `FILE_*`, `AI_*`.
- Phase 1 endpoints: `GET /api/v1/health`, `GET /api/v1/ready`, `GET /api/v1/workspace/overview`
  (interactive docs at `/api/docs` outside production).
- `/health` never touches dependencies (liveness). `/ready` checks PostgreSQL and returns
  `503 SERVICE_UNAVAILABLE` with `details` when a dependency is down.

### Configuration

Typed `Settings` (pydantic-settings) from environment variables / `backend/.env`. The database URL
is a `SecretStr`. The application **starts without any optional integration configured**
(AI, Supabase, storage, search are added when their phase begins) and even when PostgreSQL is
down (the engine connects lazily; `/ready` reports it).

## 3. Frontend architecture

```
src/
  app/            App, router, providers (i18n, query client, theme), layout (shell, sidebar, header)
  components/     ui/ (shadcn-style primitives), feedback/ (empty, error states), editor/ (Tiptap foundation)
  features/       one folder per product area (dashboard, settings); features do not import each other
  i18n/           language registry, resources, locale JSON files, useLanguage hook
  lib/api/        fetch client + Zod response validation + TanStack Query hooks
  lib/utils/      cn(), safe storage, theme helpers
  styles/         Tailwind entry and design tokens (light/dark)
  tests/          Vitest suites
```

- **API client**: one `apiGet` function validates every response with Zod against the shared
  envelope; HTTP errors, network failures, gateway errors (502/503/504 without an envelope) and
  contract violations all become typed `ApiError`s with a stable `code`, which map to localised
  messages (`errors.<CODE>`).
- **Dev proxy**: Vite proxies `/api` to `http://127.0.0.1:8000`, so there is no CORS in
  development. In production set `VITE_API_BASE_URL` and list the site origin in `CORS_ORIGINS`.
- **Server state** lives in TanStack Query; there is no global client-state library (not needed yet).

### Internationalisation and right-to-left (D14)

- English (LTR) and Urdu (RTL). `i18n/languages.ts` is the single registry (code, native name,
  direction). Translations live in `i18n/locales/<code>/translation.json`; `t()` keys are
  type-checked against the English file.
- Changing language updates translations, `<html lang>` and `<html dir>`, and is persisted to
  `localStorage` (`aiwriter.language`); a fresh page load restores it.
- Layout uses only CSS **logical properties** (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`,
  `border-e`), so the shell, sidebar, forms and drawer mirror automatically. Latin-script values
  (version numbers, request IDs) are forced `dir="ltr"` inside RTL text.
- Fonts are bundled (Inter, Noto Naskh Arabic), not loaded from a CDN.
- **Scope**: Phase 1 covers the *interface*. The Tiptap wrapper uses `dir="auto"` so mixed
  Urdu/English paragraphs render correctly. **Assumption to confirm:** RTL *document* editing and
  export (DOCX bidi runs, Urdu-capable PDF fonts) are required and are planned for Phases 6 and 9.
- Add a language: see the header comment in `i18n/languages.ts` (three small steps; a test fails until the new file has every key).

### Editor foundation

`components/editor/RichTextEditor.tsx` is a minimal Tiptap (StarterKit) wrapper whose canonical
format is ProseMirror JSON. It is not used by any page yet; it keeps the editor dependency
verified and tested. The toolbar, AI actions, autosave and revisions are Phase 6.

## 4. Documents and revisions (design for Phases 4 and 6)

Working copy + checkpoints: `documents.content_json` is updated by autosave and carries a
`revision` counter (a stale save returns `DOCUMENT_REVISION_CONFLICT`); immutable
`document_versions` are created only on meaningful events (accepting an AI edit, manual save,
restore, import, export). AI output is always a *proposal*; accepting it is the only write path.

## 5. Changes from Architecture Specification v1.0

| Topic | v1.0 | Now |
|---|---|---|
| RLS | "second protection layer" for backend queries | **Incorrect.** Backend connection bypasses RLS. Repository scoping is the boundary; RLS is deny-all against the Supabase Data API (security.md) |
| Router location | `modules/*/router.py` | Routers in `app/api/v1/`, modules hold use cases (keeps the dependency direction testable) |
| Circular FK `files` <-> `documents` | present | removed (database.md) |
| Cross-owner references | not prevented | composite FKs (database.md) |
| Job queue | `locked_at` only | lease + heartbeat + SKIP LOCKED |
| Revision error code | two names | `DOCUMENT_REVISION_CONFLICT` |
| Tiptap, Urdu | Tiptap deferred; languages undecided | Tiptap foundation + EN/UR RTL interface in Phase 1 |
