# AI Writer — Phases 1-3: Foundation, Sign-in, Documents

AI Writer is a personal AI writing and document-management application, designed so it can grow
into a SaaS product later. **Phase 1 is the foundation only**: a runnable FastAPI backend, a
React application shell (English and Urdu, left-to-right and right-to-left), a PostgreSQL database
foundation with migrations, tests, CI and documentation. AI generation, the document editor,
uploads, research, billing and teams are **not** part of Phase 1 (see `docs/development-roadmap.md`).

| Part     | Stack                                                                                 |
| -------- | ------------------------------------------------------------------------------------- |
| Backend  | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 (async) + asyncpg, Alembic, structlog |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, TanStack Query, RHF + Zod, i18next, Tiptap (foundation only) |
| Database | PostgreSQL 16 (Docker Compose locally, Supabase PostgreSQL later)                      |
| Tooling  | uv, pnpm, Ruff, mypy, pytest, ESLint, Prettier, Vitest, Playwright, GitHub Actions    |

All commands below are for **Windows PowerShell** (the terminal inside VS Code is fine). Run them
from the `ai-writer` folder unless a `cd` is shown.

---

## 1. Required software

Install once. The `winget` commands work on Windows 10/11; you can also use the installers from
each website.

| Software              | Needed version | Install (PowerShell)                                  |
| --------------------- | -------------- | ----------------------------------------------------- |
| Git                   | any recent     | `winget install --id Git.Git -e`                      |
| VS Code               | any recent     | `winget install --id Microsoft.VisualStudioCode -e`   |
| Docker Desktop        | any recent     | `winget install --id Docker.DockerDesktop -e`         |
| Node.js (LTS)         | 20.19 or newer | `winget install --id OpenJS.NodeJS.LTS -e`            |
| uv (Python manager)   | any recent     | `winget install --id astral-sh.uv -e`                 |

Python 3.12 does **not** need a separate install: `uv` downloads and manages it for you (step 3).
**Close and reopen VS Code / PowerShell after installing**, so the new programs are on your PATH.

Docker Desktop needs WSL 2 / virtualization enabled. Start Docker Desktop and wait until it says
"Engine running" before using any `docker` command.

Check everything is installed:

```powershell
git --version
node --version      # v20.19 or newer
uv --version
docker --version
docker compose version
```

## 2. Open the project

1. Extract `AI_Writer_Phase_1_Foundation_v1.0.zip`.
2. In VS Code: **File → Open Folder…** and choose the extracted `ai-writer` folder.
3. Accept the prompt to install the recommended extensions (Python, Ruff, ESLint, Prettier,
   Tailwind CSS IntelliSense, Docker).
4. Open a terminal: **Terminal → New Terminal** (PowerShell).

## 3. Backend dependencies (Python 3.12 + uv)

```powershell
cd backend
uv python install 3.12
uv sync
cd ..
```

`uv sync` creates `backend\.venv` with Python 3.12 and installs the exact versions from
`uv.lock`. You never need to activate the environment: prefix commands with `uv run`.

## 4. Frontend dependencies (pnpm)

```powershell
npm install -g pnpm@10.28.0
cd frontend
pnpm install
cd ..
```

If `npm install -g` is not allowed on your machine, use Node's built-in alternative:
`corepack enable` followed by `pnpm install` (corepack reads the pinned version from
`package.json`).

## 5. Environment variables

Three small files, all created from examples. They are git-ignored; never commit them.

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

- `.env` (root) — read by Docker Compose: database user, **password**, name and host port (5433).
- `backend\.env` — read by the API: `DATABASE_URL`, `TEST_DATABASE_URL`, CORS origins, log level.
- `frontend\.env.local` — only public browser settings. The defaults work as they are.

The example files contain a local-only password (`change-me-local-only`). The three files must
agree: if you change `POSTGRES_PASSWORD` in `.env`, change it in both URLs in `backend\.env` too.
Only edit the example values for local development. **Never** put API keys, Supabase service-role
keys or production database URLs in any file that starts with `VITE_` (browser-visible).

### Phase 2: sign-in settings

Add these values (they are also listed, empty, in the example files). Use **your own** Supabase
project URL and e-mail. They are not secrets, but the allow-list decides who may use the app.

`backend\.env`:

```
SUPABASE_URL=https://<your-project-ref>.supabase.co
ALLOWED_EMAILS=you@example.com
```

`frontend\.env.local`:

```
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Restart the backend and `pnpm dev` after changing these files. In Supabase, turn off public
signups and create your user under Authentication → Users (see `docs/setup-guide.md`).

## 6. Start the database

```powershell
docker compose up -d db
docker compose ps
```

`docker compose ps` should show `aiwriter-db` as **healthy** after a few seconds. The database
listens on `127.0.0.1:5433`; the test database `aiwriter_test` is created automatically on the
first start.

## 7. Run database migrations

```powershell
cd backend
uv run alembic upgrade head
uv run alembic current
cd ..
```

Phase 1 has an empty baseline migration (revision `0001`), so this creates only Alembic's version
table. It proves the connection and migration pipeline work. Real tables arrive in Phase 2.

## 8. Start the backend

```powershell
cd backend
uv run uvicorn app.main:create_app --factory --reload
```

(`--factory` is required: `create_app` is an application factory.) Leave this terminal running.
The API is at <http://127.0.0.1:8000>. API documentation is at <http://127.0.0.1:8000/api/docs>
(only available when `ENVIRONMENT` is not `production`).

## 9. Start the frontend

Open a **second** terminal:

```powershell
cd frontend
pnpm dev
```

Open <http://localhost:5173>. The Vite dev server proxies `/api` to the backend on port 8000, so
no CORS setup is needed in development.

## 10. Verification checklist

Work through this list; each item should pass.

- [ ] `docker compose ps` shows `aiwriter-db` healthy.
- [ ] `uv run alembic current` prints `0001 (head)`.
- [ ] <http://127.0.0.1:8000/api/v1/health> returns `{"data":{"status":"ok", ...},"meta":{...}}`.
- [ ] <http://127.0.0.1:8000/api/v1/ready> returns status `ready` with the database check `ok`.
- [ ] <http://127.0.0.1:8000/api/v1/workspace/overview> returns the Phase 1 overview.
- [ ] <http://localhost:5173> shows the **Sign in** page; after signing in with your Supabase user it shows the dashboard with the sidebar and header; the backend/database
      status cards show "Operational".
- [ ] Settings → Language → **اردو**: text switches to Urdu, the layout mirrors (sidebar on the
      right), the page `<html>` gets `lang="ur" dir="rtl"`.
- [ ] Reload the page: the chosen language and theme are still applied.
- [ ] Switch back to **English**: layout returns to left-to-right.
- [ ] **Sign out** (top right) returns to the sign-in page; opening `/settings` while signed out redirects to sign-in.
- [ ] Stop the database (`docker compose stop db`): the dashboard shows a clear error state
      instead of crashing; `docker compose start db` recovers it after a refresh.

## 11. Run the tests

### Backend (pytest, Ruff, mypy)

```powershell
cd backend
$env:TEST_DATABASE_URL = "postgresql+asyncpg://aiwriter:change-me-local-only@127.0.0.1:5433/aiwriter_test"
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run mypy
cd ..
```

If `TEST_DATABASE_URL` is also in `backend\.env` (it is, by default) you can skip the `$env:` line.
**Tests marked as database tests are skipped, not failed, when the database is unreachable** —
check the summary line: you want zero skipped.

### Frontend (Vitest, ESLint, Prettier, TypeScript, build)

```powershell
cd frontend
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
cd ..
```

### End-to-end (Playwright, mocked API)

```powershell
cd frontend
pnpm exec playwright install chromium
pnpm test:e2e
cd ..
```

The e2e tests start the Vite dev server themselves and mock the API, so the backend does not need
to be running. They check English, Urdu, RTL, and persistence after a reload.

## 12. Stopping and resetting

```powershell
docker compose stop db          # stop, keep data
docker compose down             # remove container, keep data
docker compose down -v          # remove container AND delete all local database data
```

## 13. Common errors and solutions

| Symptom | Cause and fix |
| ------- | ------------- |
| `docker : The term 'docker' is not recognized` | Docker Desktop is not installed or the terminal was opened before installing. Install it, restart VS Code. |
| `error during connect ... docker_engine ... cannot find the file` | Docker Desktop is not running. Start it and wait for "Engine running". |
| `required variable POSTGRES_PASSWORD is missing a value` | You skipped `Copy-Item .env.example .env`. Run it from the `ai-writer` root, then retry. |
| `port is already allocated` / `bind: ... 5433` | Another program uses port 5433. Change `POSTGRES_PORT` in `.env` and the port in both URLs in `backend\.env`. |
| `password authentication failed for user "aiwriter"` | The database volume was created with an older password. Run `docker compose down -v`, then `docker compose up -d db`. (This deletes local data.) |
| `ConnectionRefusedError` / `Connect call failed ('127.0.0.1', 5433)` | Database is not running or still starting. `docker compose up -d db`, wait until healthy. |
| `uvicorn ... Error loading ASGI app` / `Attribute "create_app" is not a factory` | You forgot `--factory`. Use `uv run uvicorn app.main:create_app --factory --reload`. |
| `uv : The term 'uv' is not recognized` | Restart the terminal after installing; or run `winget install --id astral-sh.uv -e`. |
| `pnpm : File ...pnpm.ps1 cannot be loaded because running scripts is disabled` | Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then reopen the terminal. Or use `pnpm.cmd`. |
| `pnpm : The term 'pnpm' is not recognized` | `npm install -g pnpm@10.28.0`, reopen the terminal (or `corepack enable`). |
| `Unsupported engine` / Node too old | Install Node.js LTS 20.19+ (`winget install --id OpenJS.NodeJS.LTS -e`). |
| Dashboard shows "Could not reach the server" / `ECONNREFUSED ::1:8000` | Backend not running, or Windows resolved `localhost` to IPv6. Start the backend; the dev proxy already uses `127.0.0.1`. |
| Browser console shows a CORS error | Only happens with an absolute `VITE_API_BASE_URL`. Add the page origin (for example `http://localhost:5173`) to `CORS_ORIGINS` in `backend\.env`, restart the backend. |
| Many backend tests show `skipped` | `TEST_DATABASE_URL` is unset or the database is down. Start the database and set the variable (section 11). |
| `playwright ... browser executable doesn't exist` | Run `pnpm exec playwright install chromium`. |
| Urdu text looks like boxes | Fonts are bundled with the app; hard-refresh (Ctrl+F5). If it persists, clear the site data. |
| Line endings warning from Git (`LF will be replaced by CRLF`) | Harmless; `.gitattributes` keeps files LF in the repository. |

More detail (VS Code setup, GitHub push, Supabase notes, troubleshooting): `docs/setup-guide.md`.

## 14. Project layout

```
ai-writer/
├── README.md            this file
├── CLAUDE.md            rules for AI-assisted development
├── docker-compose.yml   local PostgreSQL
├── .github/workflows/   CI (backend + frontend checks)
├── docs/                architecture, security, database, roadmap, setup guide, ADRs
├── backend/             FastAPI application, Alembic migrations, tests
└── frontend/            React application, tests
```

Read `docs/architecture.md` for the design, `docs/security.md` for the authorization model, and
`docs/adr/` for the recorded decisions.

## 15. What is intentionally missing

No AI provider or API key, no document storage or editor, no uploads, research, billing or teams. The Tiptap dependency and a
small editor foundation are present so later phases can build on them. Sign-in needs a free Supabase project (Phase 2); without the Supabase settings the sign-in
page explains what is missing.
