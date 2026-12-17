# Setup Guide

Companion to the root `README.md` (which has the install-and-run commands). This guide covers VS
Code, GitHub, Supabase notes and troubleshooting. Commands are Windows PowerShell.

## 1. VS Code setup

1. Open the extracted `ai-writer` folder (**File → Open Folder…**). Open the folder itself, not its
   parent, so `.vscode/` settings apply.
2. Install the recommended extensions when prompted (they come from `.vscode/extensions.json`):
   Python, Ruff, ESLint, Prettier, Tailwind CSS IntelliSense, Docker.
3. Select the Python interpreter: **Ctrl+Shift+P → Python: Select Interpreter → Enter interpreter
   path…** and choose `backend\.venv\Scripts\python.exe` (created by `uv sync`).
4. Format on save is configured: Prettier for the frontend, Ruff for the backend.
5. Use two terminals: one running `uv run uvicorn app.main:create_app --factory --reload` in
   `backend`, one running `pnpm dev` in `frontend`. Use **Terminal → Split Terminal**.
6. Use **View → Terminal → PowerShell**. If scripts are blocked:
   `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## 2. Pushing to GitHub

First check no secrets will be committed. The `.gitignore` excludes `.env`, `backend\.env`,
`frontend\.env.local`, `.venv`, `node_modules`, build output and test artifacts.

```powershell
git init -b main
git add .
git status                      # review: there must be NO .env files in the list
git commit -m "Phase 1 foundation"
```

Create an **empty private** repository on GitHub (no README, no .gitignore), copy its URL, then:

```powershell
git remote add origin https://github.com/<your-username>/ai-writer.git
git push -u origin main
```

If Git asks who you are: `git config --global user.name "Your Name"` and
`git config --global user.email "you@example.com"`. Sign in through the browser prompt (Git
Credential Manager) when pushing. Check the **Actions** tab: the CI workflow runs backend, frontend
and end-to-end jobs. The first run installs everything from scratch and takes a few minutes.

Suggested workflow: one branch per change (`git switch -c feature/<name>`), open a pull request,
let CI pass, merge. Never commit directly with secrets in the history; if one is committed by
accident, rotate the secret — deleting the commit is not enough.

## 3. Supabase notes

Phase 2 uses Supabase **only for sign-in**; your tables stay in the local Docker database. For
sign-in you need: the project URL, the *publishable* key (frontend), signups disabled and your
user created (README, Phase 2 settings). The numbered list below also covers the later move of
the database itself to Supabase:

1. Create a project and set a strong database password. Choose a region near you.
2. **Connection string.** Open the project's *Connect* panel and pick the **Session pooler**
   connection (port 5432 on the pooler host). Reasons: the direct connection is IPv6-only on many
   plans, and the **transaction pooler (port 6543) does not support asyncpg prepared statements**
   and is not recommended for this backend (decision D18, `docs/database.md`).
3. Put it in `backend\.env` as `DATABASE_URL`. `postgresql://` and `postgres://` forms are
   converted to the asyncpg driver automatically, and `sslmode=` is translated to asyncpg's `ssl`.
   Supabase requires TLS: use `?sslmode=require` (or `verify-full` with the CA certificate).
4. Run migrations against it deliberately: `uv run alembic upgrade head` with the Supabase URL in
   the environment. Take a backup first for anything but an empty project.
5. **Keys.** The `anon`/publishable key is public by design but is not needed by this backend. The
   `service_role` key and the database password are secrets: backend environment only, never in
   `frontend\.env.local`, never committed. See `docs/security.md`.
6. **Row-Level Security.** The backend connects as a role that bypasses RLS, so RLS is **not** the
   backend's protection; repository `owner_id` scoping is (ADR 0007). Enable RLS with no
   policies (deny-all) on every table so the Supabase Data API cannot read them. Whether to also
   enforce RLS through a non-owner role is open decision D16.
7. **JWT signing keys (required).** In *Authentication → JWT Keys* (called *Signing Keys* in some dashboards) the project must use an **asymmetric** key (ECC P-256 is the default for new projects). The backend does not accept the legacy shared-secret (HS256) setting. If your project still uses it, create and rotate to an asymmetric key there.
8. **Auth (Phase 2).** Disable public signups in *Authentication → Providers/Sign-in settings* and
   invite your own user; the backend additionally enforces an email allow-list (D12). The backend
   verifies JWTs against the project's JWKS endpoint.
9. **Storage (Phase 7).** Buckets must be private; access goes through the backend with signed
   URLs of short lifetime.

## 4a. AI writing (Phase 5): add your Gemini key

1. Create an API key in Google AI Studio (aistudio.google.com, "Get API key").
2. Open `backend\.env` in VS Code (it is not committed to Git) and add these lines, pasting your
   key after the equals sign. Never paste the key into chat, the frontend or Git:

   ```
   AI_PROVIDER=gemini
   GEMINI_API_KEY=paste-your-key-here
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

   `GEMINI_MODEL` can be changed to any model your key can use (see Google AI Studio).
3. Restart the backend. To try the screens without a key, use `AI_PROVIDER=demo`.
4. Free-tier note: Google may use content sent on the free tier to improve its products. Avoid
   sensitive documents there.

## 4. Troubleshooting

Start with the table in README section 13. Additional checks:

| Problem | What to try |
| ------- | ----------- |
| Backend starts but `/api/v1/ready` says not ready | `docker compose ps`; check `DATABASE_URL` host/port/password match `.env`; `docker compose logs db`. |
| Alembic: `Can't locate revision` / wrong database | Run it inside `backend`, and check `DATABASE_URL` points at the database you expect. |
| `uv sync` fails to download Python | Corporate proxy or no network. Install Python 3.12 from python.org, then `uv sync --python 3.12`. |
| `uv sync` TLS / certificate errors | Set `$env:UV_NATIVE_TLS = "1"` and retry. |
| `pnpm install` fails with `ERR_PNPM_OUTDATED_LOCKFILE` | Use `pnpm install --frozen-lockfile` only if the lockfile is current; otherwise `pnpm install` regenerates it. |
| Vite: `EADDRINUSE 5173` | Another dev server is running. Close it, or `pnpm dev --port 5174` and add that origin to `CORS_ORIGINS` if not using the proxy. |
| Port 8000 already in use | Run uvicorn with `--port 8001` and set `VITE_DEV_API_PROXY_TARGET=http://127.0.0.1:8001` in `frontend\.env.local`. |
| VS Code shows import errors in Python | Select the `backend\.venv` interpreter (section 1.3). |
| Docker volume permission or corrupted data | `docker compose down -v` then `docker compose up -d db` (deletes local data). |
| Line-ending diffs everywhere | Files are LF; keep `.gitattributes`. `git config core.autocrlf false` avoids conversions. |
| Language does not persist | Browser blocks local storage (private mode / site data blocked). The app still works; the choice just resets on reload. |

## 4b. File upload (Phase 7)

Nothing to configure: uploaded originals are kept in `backend/storage` (a private folder that is
never committed or served) and a background worker starts together with the API. After updating,
run `uv sync` in `backend` (new packages: pypdf, python-docx) and `uv run alembic upgrade head`.
Optional settings are in `backend/.env.example` (`STORAGE_DIR`, `MAX_UPLOAD_BYTES`, ...). Back up
`backend/storage` together with the database: the originals live only there.

### Reading scans and pictures with AI (OCR)

After updating run `uv run alembic upgrade head` in `backend` (migration 0009) and restart the
backend. It uses the Gemini key you already have in `backend/.env`; the model in `GEMINI_MODEL` must
accept PDF and picture input. Upload a scanned PDF or a PNG/JPG/WebP file on the Files page and
choose "Read text with AI": the file is then sent to Google. Optional: `MAX_OCR_PAGES` (20),
`OCR_TIMEOUT_SECONDS` (120).

### Pictures in documents

After updating run `uv run alembic upgrade head` in `backend` (migration 0008) and `pnpm install` in
`frontend` (new package `@tiptap/extension-image`). Optional: `MAX_IMAGE_BYTES` in `backend/.env`
(default 5 MB). Back up `backend/storage` together with the database: pictures live only there.

### Unused-picture clean-up

`IMAGE_CLEANUP_MODE` in `backend/.env`: `dry_run` (default, only logs how many pictures are unused),
`on` (deletes them) or `off`. Optional `IMAGE_CLEANUP_GRACE_HOURS` (24) and
`IMAGE_CLEANUP_INTERVAL_HOURS` (24). Look for the log line `image_cleanup_done` after starting the
backend; when the `unused` count matches what you expect, set `IMAGE_CLEANUP_MODE=on`. Pictures
used by any document, the trash or any saved version are always kept.

### Web research (Brave Search)

1. Create a Brave Search API key in the Brave Search API dashboard (the free monthly credit is
   shown there; check the plan and spending limit yourself).
2. Put it in `backend/.env` as `BRAVE_API_KEY=...` (never in chat, never in the frontend, never in
   Git) and restart the backend. Without a key the panel answers "not ready"; with
   `SEARCH_PROVIDER=demo` it shows canned results so you can try the screens.
3. In a document press **Research**, search, then **Open**, **Insert link**, **Add to sources**, or
   select results and **Answer with sources** (this sends the question and the selected snippets to
   Google Gemini after you confirm).

## 5. Where things are documented

- `docs/architecture.md` — structure and request flow.
- `docs/security.md` — authorization boundary, RLS correction, threat notes.
- `docs/database.md` — schema conventions, foreign keys, indexes, connection modes, jobs.
- `docs/development-roadmap.md` — phases and open decisions.
- `docs/adr/` — decision records.
- `CLAUDE.md` — rules for AI-assisted development.
