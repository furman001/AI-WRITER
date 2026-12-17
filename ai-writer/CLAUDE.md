# CLAUDE.md — Rules for AI-assisted development of AI Writer

Read this file first in every session. It is the contract between the project owner and any AI
assistant (Claude or another) that writes code here. When something here conflicts with a request,
say so and ask before proceeding.

## 1. Project summary

AI Writer: a personal AI writing and document-management app, SaaS-ready later. The owner works
on Windows with VS Code and PowerShell and receives work as complete files (ZIP or patches).
Current state: **Phases 1 (foundation), 2 (profiles, Supabase sign-in, allow-list) and 3 (documents + basic editor with autosave, trash) complete**; 4 (search, sort, duplicate, flat folders) complete; 5 (AI writing v1, Gemini) complete; Phase 6 (toolbar, counts, text direction, Word-style formatting, find/replace, version history) and TXT/Markdown export done; Phase 7 part 1 (file upload, job queue, TXT/MD/DOCX/PDF extraction), part 2 (images in the editor, ADR 0030) and part 3 (OCR with Gemini, ADR 0031) done; Word and PDF export done (ADR 0032); unused-picture clean-up done (ADR 0033); Phase 8 part 1 (web research panel with Brave, ADR 0034) done (see `docs/development-roadmap.md`).

## 2. Working agreement

- Inspect the existing code before changing it. Explain the approach before major changes.
- Never overwrite existing work or change the approved stack without explicit approval.
- Do not invent unconfirmed technology: if a decision is open (section 11), ask.
- Never claim a test, build or command passed unless it was actually executed. State what could
  not be run (for example Docker, Windows-only behaviour).
- Deliver complete files with exact paths. No pseudocode, no placeholders, no "add this yourself".
- Keep changes small and reviewable; one concern per change; update docs and tests with the code.
- Record significant decisions as a new ADR in `docs/adr/` (never edit an accepted ADR's decision
  silently; supersede it).

## 3. Architecture

Modular monolith, separate frontend and backend, API prefix `/api/v1`.

```
api  →  modules  →  infrastructure  →  core        (imports may only point rightwards)
worker (like api) may import modules, infrastructure and core; nothing imports worker except main
```

- `app/core`: settings, errors, logging, request context, response envelopes, security helpers.
  Imports nothing else from the app.
- `app/infrastructure`: technical adapters (database engine/session, later storage, AI providers,
  job queue). No business rules.
- `app/modules/<name>`: business logic (`schemas.py`, `service.py`, later `repository.py`,
  `models.py`). **A module never imports another module**; shared needs go through `core` or are
  composed in `api`.
- `app/api`: HTTP only — routers, dependencies, request/response mapping. No business logic.
- This rule is enforced by `backend/tests/test_architecture.py`. Do not weaken that test.

Responses use envelopes: success `{"data": ..., "meta": {"request_id": ...}}`, failure
`{"error": {"code", "message", "request_id", "details?"}}`. The frontend validates both with Zod.

## 4. Technology stack (approved — do not change without approval)

Backend: Python 3.12, FastAPI, Pydantic v2 / pydantic-settings, SQLAlchemy 2 async + asyncpg,
Alembic, structlog. Database: PostgreSQL 16 (Docker Compose locally; Supabase PostgreSQL later).
Frontend: React 19, TypeScript (pinned 6.x, ADR 0019), Vite, Tailwind CSS 4, shadcn/ui-style
components, React Router, TanStack Query, React Hook Form + Zod, i18next/react-i18next, Tiptap.
Tools: uv, pnpm, Ruff, mypy (strict), pytest, ESLint, Prettier, Vitest, Playwright, GitHub Actions.

Do not add dependencies casually: each needs a reason, and must work offline from the lockfiles.
Do not use PyMuPDF (AGPL, D4). Do not hard-code an AI provider (D3).

## 5. Folder responsibilities

| Path | Responsibility |
| ---- | -------------- |
| `backend/app/core` | Config, errors, logging, request context, envelopes, security helpers |
| `backend/app/infrastructure/db` | Declarative base, mixins, naming convention, engine and session |
| `backend/app/modules/*` | Business logic per domain (health, workspace, identity, documents, folders, ai, files, jobs, images) |
| `backend/app/worker` | Job worker: composes modules for background jobs (ADR 0029) |
| `backend/app/api` | Routers (`v1/`), dependencies (`deps.py`) |
| `backend/alembic` | Migrations. Alembic owns the schema; never `create_all` |
| `backend/tests` | pytest tests; `route_policy.py` classifies every route |
| `frontend/src/app` | App shell, providers, router, navigation |
| `frontend/src/components` | Reusable UI (`ui/` primitives, `feedback/`, `editor/`) |
| `frontend/src/features` | One folder per user-facing feature |
| `frontend/src/i18n` | i18next setup and locale files (`locales/<lang>/translation.json`) |
| `frontend/src/lib` | API client (`lib/api`), utilities |
| `frontend/src/tests`, `frontend/e2e` | Vitest unit/component tests, Playwright e2e |
| `docs` | Architecture, security, database, roadmap, setup guide, ADRs |

## 6. Coding standards

Python: full type hints (mypy strict); async all the way for I/O; Ruff-clean (line length per
`pyproject.toml`); no bare `except`; no `print` (use structlog); pydantic models for all request and
response bodies; raise `AppError` subclasses, never return ad-hoc error dicts; no business logic in
routers; no raw SQL string building from input (use SQLAlchemy expressions / bound parameters).

TypeScript: `strict`; no `any` (use `unknown` and Zod); function components and hooks; server state
in TanStack Query, never copied into local state; forms via React Hook Form + Zod; API calls only
through `lib/api`; Prettier + ESLint clean.

UI and i18n: **no hardcoded user-visible strings** — add keys to every locale file (`en` and `ur`;
the key-parity test fails otherwise). Use CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`,
`start-*`, `end-*`, `text-start`) instead of left/right so RTL works. Icons that imply direction
must flip in RTL. Respect accessibility: labels, focus states, keyboard navigation, contrast.
Adding a language: new `locales/<code>/translation.json`, register in `languages.ts`, set its
direction, add a font if needed.

Naming: Python `snake_case` / `PascalCase`; TS `camelCase` / `PascalCase` components; files
`PascalCase.tsx` for components, `camelCase.ts` otherwise; database tables plural `snake_case`;
migration messages imperative.

## 7. Security rules (non-negotiable)

1. **The backend is the authorization boundary** (`docs/security.md`, ADR 0007). Every query on
   user-owned data is scoped by `owner_id` from the verified `Principal`. Never trust a user id from
   a body, query string or path. "Not yours" returns 404, same as "does not exist".
2. **RLS is not a backend protection layer.** Supabase `service_role` / `postgres` bypass it. Never
   claim otherwise. RLS (deny-all) only guards Supabase's Data API. D16 covers any enforceable RLS.
3. Never expose service-role keys, database URLs, JWT secrets or provider API keys to the browser.
   `VITE_*` variables are public. Secrets live in untracked `.env` files or the host's secret store.
4. Never commit `.env`, `.env.local`, keys, dumps or uploaded user data. `.gitignore` covers them;
   check `git status` before committing.
5. Every new route must be classified in `tests/route_policy.py` (`public` or `user_scoped`); the
   test suite fails for unclassified routes. A `user_scoped` route needs cross-user isolation tests
   covering every access path (read, list, update, delete, search, export, job).
6. Validate all input at the edge (Pydantic / Zod). Do not echo raw input or exceptions in errors.
7. Logs must not contain secrets, tokens, passwords, document text or prompts.
8. Uploaded files: private storage only, validate type/size, never serve from a public path (Phase 7).
9. Pin and review dependencies; no unreviewed install scripts.

## 8. Testing requirements

Every change ships with tests. Before declaring work done, run and report real results:

```powershell
# backend (from backend/, database running, TEST_DATABASE_URL set)
uv run pytest ; uv run ruff check . ; uv run ruff format --check . ; uv run mypy
# frontend (from frontend/)
pnpm lint ; pnpm format:check ; pnpm typecheck ; pnpm test ; pnpm build
# e2e (when UI behaviour changes)
pnpm test:e2e
```

Zero skipped database tests is the expectation. New API routes need success, validation-error and
not-found tests plus isolation tests (section 7.5). New UI text needs both locales. Bug fixes start
with a failing test. CI (`.github/workflows/ci.yml`) runs the same commands and must stay green.

## 9. Database rules

Alembic owns the schema: one migration per change, reversible where possible, reviewed by reading
the generated SQL. Every user-owned table has `owner_id NOT NULL` with an index, and child tables
use composite foreign keys `(parent_id, owner_id)` so cross-owner references are impossible.
Connection: use the Supabase **session pooler** or direct connection; avoid the transaction pooler
(asyncpg prepared statements). See `docs/database.md`.

## 10. Phase boundaries

Phases 1-3 (done): foundation, profiles/settings, authentication, principal, isolation tests,
documents with a basic editor. Phase 4 (done): search, sort, duplicate, flat folders. Phase 5 (done, v1): AI writing with Gemini (decision D3: Gemini now, Anthropic later). Later phases are in `docs/development-roadmap.md`. **Do not implement future
phase features early** (AI generation, editor, documents, uploads, research/RAG, agents, billing,
teams, OCR, hosting config). Build only what the current phase requires, and do not scaffold
empty placeholder folders for future features. If a task spans phases, propose a split first.

## 11. Open decisions (ask, do not assume)

D3 resolved for now: Gemini first, Anthropic later (ADR 0023) · D5 hosting · D6 resolved (ADR 0034) · D13 resolved (ADR 0031) ·
D16 enforceable RLS via a non-owner role · D17 RTL document editing/export scope ·
D18 Supabase connection mode. Resolved ones are in `docs/adr/`.

## 12. Instructions for future AI-assisted sessions

1. Read this file, `docs/architecture.md`, `docs/security.md`, `docs/development-roadmap.md`.
2. Inspect the files you will touch; summarise what exists and your plan; wait for approval on
   anything major (new dependency, schema change, new module, security-relevant change).
3. Implement in small steps; keep the layered import rule; add tests alongside.
4. Run the checks in section 8; report actual output, including failures and skipped tests.
5. Update docs and add an ADR when a decision changes. Update `docs/development-roadmap.md`.
6. Hand over complete changed files (or a ZIP) with exact Windows PowerShell commands to apply and
   verify them. Never ask the owner to hand-edit generated code.
7. Mention known limitations and any manual steps plainly.
