# Security and Authorization Design

Status: Phases 1 and 2 are implemented (see "Implemented in Phase 1" and "Implemented in Phase 2");
later phases are design. This document **replaces** the Row-Level Security wording in
the earlier Architecture Specification v1.0, which was wrong in one respect (section 2).

## 1. The authorization boundary (what actually protects user data)

**The backend application is the authorization boundary.**

```
Browser ──JWT──▶ FastAPI ──▶ Service ──▶ Repository ──SQL (owner_id = :user)──▶ PostgreSQL
                  │ verifies token        │ receives a Principal   │ every query is scoped
                  │ builds Principal      │ never a raw user id    │ by the principal's id
```

1. **Authentication.** The browser signs in with Supabase Auth and receives a short-lived JWT.
   FastAPI verifies the signature against Supabase's published signing keys (JWKS), and checks
   `iss`, `aud` (`authenticated`) and `exp`. The user ID is the `sub` claim (a UUID).
2. **Identity propagation.** The verified `sub` becomes an immutable `Principal` object created
   once per request by a FastAPI dependency. It is passed to services and from there to
   repositories as a typed argument. User identity is **never** read from a request body, query
   string or path parameter. Background jobs carry `owner_id` in the `jobs` row and rebuild the
   principal from it; a job payload cannot name a different owner.
3. **Repository scoping.** Every repository method that touches a user-owned table takes the
   principal and adds `WHERE owner_id = :principal_id`. There is deliberately no
   "get by id" without an owner. A resource that exists but belongs to someone else is
   indistinguishable from one that does not exist: both return `404 NOT_FOUND`.
4. **Database-enforced consistency** (works even through a privileged connection, see 3.2):
   `owner_id NOT NULL`, and composite foreign keys so a child row can never point at a parent
   owned by a different user (see `docs/database.md`).

## 2. Correction: Row-Level Security does NOT protect the backend's queries

The earlier specification described RLS as a "second protection layer" for backend queries.
**That was incorrect.** PostgreSQL bypasses RLS for:

- roles with the `BYPASSRLS` attribute, which includes Supabase's `service_role` and the
  `postgres` role;
- superusers;
- the **table owner**, unless the table uses `FORCE ROW LEVEL SECURITY`.

The backend connects to Supabase Postgres with a privileged connection string (the migration
and owner role, typically `postgres`). RLS policies are therefore **not evaluated** for any
query the backend makes. A bug in a repository (a missing `owner_id` filter) would not be caught
by RLS. We do not claim otherwise.

### What RLS is still used for

Supabase automatically exposes every table in the `public` schema through its own REST "Data
API", usable with the public `anon` key and with any logged-in user's JWT. To make sure nobody
can bypass FastAPI by calling that API directly:

- **Every table gets `ENABLE ROW LEVEL SECURITY` and no policies for `anon` / `authenticated`**
  (deny-all). Additionally `REVOKE ALL` on application tables from `anon` and `authenticated`,
  and (optionally) switch the Data API off in the Supabase dashboard.
- This protects a *different attack path* (direct Data API access). It is not protection for
  backend queries.

### Optional hardening: enforceable RLS for backend queries (decision D16, not adopted yet)

RLS can protect backend queries only if the connection is not privileged:

- Migrations run as `app_migrator` (table owner). The API and worker connect as a separate
  login role `app_backend` that is **not** the owner and does **not** have `BYPASSRLS`.
- Policies on each owned table: `USING (owner_id = current_setting('app.user_id')::uuid)`.
- Every request transaction starts with `SELECT set_config('app.user_id', :uid, true)`
  (transaction-local, so it is safe with connection pools).
- Costs: every database access must run inside a transaction that sets the user; jobs and
  administrative tasks need a deliberate, audited bypass path; migrations need role management.

Recommendation: decide at the start of Phase 2. If adopted, repository scoping remains the
primary control and RLS becomes a genuine second layer, verified by tests that connect as
`app_backend` with a wrong `app.user_id` and expect zero rows. Until then the documentation and
tests treat repository scoping as the only backend authorization layer.

## 3. Credentials

| Credential | Where it lives | Never |
|---|---|---|
| Supabase **service-role key** | Backend/worker environment variables only | Browser, `VITE_*` variables, git, logs |
| Database URL (privileged) | Backend/worker environment variables only | Browser, git, logs, error responses |
| Supabase **anon key** and project URL | Frontend (public by design, Phase 2) | — |
| AI provider keys (Phase 5+) | Backend environment variables only | Browser, prompts, logs |

Everything prefixed `VITE_` is embedded in the public JavaScript bundle. `frontend/.env.example`
repeats this warning. The `service-role` key bypasses RLS **and** Storage policies: leaking it
exposes all data, so it is never given to a browser, even "just for testing".

## 4. Storage (Phase 7)

Implemented in Phase 7 part 1 with a local private folder (ADR 0028); the rules below hold for
Supabase Storage later. The file name is sent in the `X-Filename` header (not the URL) so access
logs never record it, and logs never contain file names or text.

- Private bucket, no public policies. The browser never receives storage credentials.
- The backend authorizes the user (principal owns the `files` row), then either streams the file
  or issues a **short-lived signed URL** (about 60 seconds). The service-role key makes the
  signing call; it bypasses Storage policies, so authorization is the backend's job.
- Object keys are generated by the server: `{owner_id}/{file_id}` (no user-supplied paths).
- Downloads use `Content-Disposition: attachment`. User-uploaded HTML or SVG is never served
  inline from an application origin (stored-XSS risk).
- Validation: extension allow-list, content signature check, size/page/time limits, encrypted
  or corrupt files rejected, parsers run in the worker with resource limits.

## 5. Signup control (personal release)

Disable "Allow new users to sign up" in Supabase and create your user from the dashboard (or
invite by email). Supabase has no built-in allow-list, so Phase 2 also adds an optional
`ALLOWED_EMAILS` check in the backend principal dependency. Open signup is a Phase 12 (SaaS)
feature and requires quotas and abuse controls first.

## 6. Cross-user isolation tests (required for every resource path)

Rule: **no user-scoped route ships without a cross-user test.**

- `backend/tests/route_policy.py` lists every route as `public` or `user_scoped`.
  `test_route_policy.py` fails if a route is added without a classification, or if a stale
  entry remains. (Implemented in Phase 1.)
- Phase 2 added `tests/test_cross_user_isolation.py` (see below). The target design is: two users A and B and, for every `user_scoped`
  route and HTTP method, assertions that B cannot read, list, update, delete, export, download
  or attach AI tasks to A's resources, and that A's IDs return `404` for B.
- `test_cross_user_isolation.py` lists the covered routes, and a test fails when the set of
  `user_scoped` routes in `ROUTE_POLICY` differs from that list, so a new `user_scoped` route
  without isolation tests fails the suite.
- If D16 (enforceable RLS) is adopted, additional tests connect as `app_backend` and verify
  that queries without the right `app.user_id` return nothing.

## 7. AI-specific security (Phase 5+)

- Uploaded documents and web pages are untrusted data, delimited in prompts and never treated
  as instructions. Model output never triggers writes, tool calls or file operations; the only
  write path from AI is a user pressing Accept.
- Provider-bound context is minimised; prompts and completions are not logged.
- Per-user rate limits and token budgets protect against runaway cost.

## 8. Implemented in Phase 1

| Control | Where | Test |
|---|---|---|
| Security headers (nosniff, frame deny, no-referrer, no-store; HSTS in production) | `app/core/security.py` | `test_security_headers_and_cors.py` |
| Explicit CORS origins; wildcard rejected; no cookies/credentials | `app/main.py`, `app/core/config.py` | same, `test_config.py` |
| Stable error envelope; no stack traces or input echoed | `app/core/errors.py` | `test_errors.py` |
| Database URL stored as `SecretStr`, never printed or returned | `app/core/config.py` | `test_config.py`, `test_health.py` |
| API docs disabled in production | `app/main.py` | `test_security_headers_and_cors.py` |
| Route authorization policy registry | `tests/route_policy.py` | `test_route_policy.py` |
| Layered dependency rule | `tests/test_architecture.py` | itself |
| No secrets in the frontend | `frontend/.env.example` (public values only) | review |

Not in Phase 1 (by design): authentication, rate limiting, file handling, AI calls.

## 9. Implemented in Phase 2

- **Token verification** (`app/infrastructure/auth/verifier.py`): Supabase access tokens are
  verified against the project's public keys (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`,
  cached 10 minutes). Only `ES256` and `RS256` are accepted, so `alg: none` and shared-secret
  (`HS256`) tokens are rejected. `exp`, `sub`, `aud` (`authenticated`) and `iss`
  (`<SUPABASE_URL>/auth/v1`) are required; anonymous users and tokens without an e-mail are
  rejected. No Supabase secret is stored in the backend.
- **Principal** (`app/core/principal.py`, `app/api/deps.py`): built from the verified token only.
  A missing or invalid token is `401 UNAUTHORIZED`; a valid user whose e-mail is not in
  `ALLOWED_EMAILS` is `403 FORBIDDEN`; an empty allow-list denies everyone (fail closed); no
  `SUPABASE_URL` answers `503` on protected routes while public routes keep working. If the key
  endpoint cannot be reached the answer is `503`, not `401`.
- **Repository scoping**: `app/modules/identity/repository.py` filters every query by
  `principal.user_id`. There is no function that takes an arbitrary user id.
- **Routes**: `GET /api/v1/me`, `PATCH /api/v1/me/settings` (`user_scoped`). The settings body
  rejects unknown fields (including `user_id`).
- **Row-Level Security**: `profiles` and `user_settings` have RLS enabled with no policies, which
  blocks Supabase's Data API. It does not protect backend queries (section 2).
- **Tests**: `test_auth_verifier.py` (expired, wrong key, audience, issuer, `alg: none`, HS256,
  anonymous), `test_jwks_verifier.py` (real HTTP key fetch), `test_me.py` (401/403/503, allow-list),
  `test_cross_user_isolation.py` (B cannot read or change A; identity cannot be chosen via body,
  query or path).
- **Known limits**: projects still on Supabase's legacy shared-secret (HS256) JWT setting are
  not supported (migrate the project to asymmetric signing keys). The access token lives in the
  browser's local storage (supabase-js default), so an XSS bug would expose it; the app ships a
  strict set of response headers and never renders untrusted HTML. Login attempts are rate-limited
  by Supabase, not by this backend. Passwords never reach the backend.

## 10. Implemented in Phase 3 (documents)

- **Routes** (all `user_scoped`): `GET/POST /api/v1/documents`, `GET/PATCH/DELETE
  /api/v1/documents/{id}`, `POST /api/v1/documents/{id}/restore`, `DELETE
  /api/v1/documents/{id}/permanent`.
- **Scoping**: every repository function filters by `owner_id = principal.user_id`; there is no
  function that takes an owner id. "Not yours" and "does not exist" are both `404`.
- **Input**: bodies reject unknown fields (so `owner_id` cannot be sent), titles are limited to
  255 characters, content must be a ProseMirror `doc` of at most 1,000,000 bytes.
- **Lost-update protection**: saves must name the revision they were based on (`409` otherwise).
- **Tests**: `test_documents.py` and the document cases in `test_cross_user_isolation.py` (user B
  cannot list, read, edit, trash, restore or permanently delete user A's documents, and cannot
  choose the owner on create).
- **Logs** never contain document text or titles.
- **Known limits**: no sharing, no version history yet (Phase 6), no rate limits.

### Phase 4 additions (search, sort, duplicate)

- `GET /api/v1/documents?q=...&sort=...` searches only the caller's own documents (title and
  plain text), case-insensitive. `%`, `_` and `\\` in the search text are matched literally;
  the text is a bound parameter. Search text is limited to 100 characters; `sort` is one of
  `updated`, `created`, `title` (anything else is `422`).
- `POST /api/v1/documents/{id}/duplicate` copies only a document the caller owns (otherwise `404`).
- Tests: search/sort/duplicate cases in `test_documents.py`, and
  `test_user_b_cannot_duplicate_or_search_user_a_documents` in `test_cross_user_isolation.py`.
- Search text is not logged.

### Phase 4 additions (folders)

- **Routes** (all `user_scoped`): `GET/POST /api/v1/folders`, `PATCH/DELETE /api/v1/folders/{id}`,
  `PUT /api/v1/documents/{id}/folder`; `folder_id` / `unfiled` filters on the document list and
  `folder_id` on document creation.
- Every folder query filters by `owner_id`; names are unique per user, and a name used by another
  user is never revealed (user B can reuse it). The composite key `(folder_id, owner_id)` makes it
  impossible for the database to hold a document in someone else's folder; the API answers `404`.
- Tests: `test_folders.py` and four folder cases in `test_cross_user_isolation.py`.

## 11. Implemented in Phase 5 (AI writing)

- **Key handling**: `GEMINI_API_KEY` lives only in `backend/.env` (or the host's secret store). It is
  a `SecretStr`, sent only in the `x-goog-api-key` header, never in a URL, response or log. The
  browser only talks to this backend.
- **Route** `POST /api/v1/ai/transform` (`user_scoped`): requires sign-in and the allow-list;
  unknown fields are rejected; input is limited (`AI_MAX_INPUT_CHARS`, default 20000); each user
  is limited (`AI_REQUESTS_PER_MINUTE`, default 10).
- **Logs** record provider, action, character counts and duration, never document text, prompts
  or answers (tested). Provider errors keep only the HTTP status code.
- **Prompt injection**: document text is passed as marked data with an instruction not to follow
  instructions inside it. This reduces, but cannot remove, the risk. The AI can only return text;
  it cannot call tools, and the person must accept before anything changes.
- **Privacy**: text you send leaves this app and goes to Google. On the free tier Google may use
  it to improve its products (verify the current terms). Do not use sensitive documents there.
- **Tests**: `test_ai.py` (every action, validation, limits, 503/502/429, no leaking, rate limit
  per user, Gemini adapter against a fake server). No real Gemini call is part of the tests.

### Clock skew and AI diagnostics (Update 11)

- Sign-in tokens are checked with a small tolerance (`AUTH_CLOCK_SKEW_SECONDS`, default 30, at
  most 600) for the difference between the token's times and this computer's clock. It is not a
  fix for a wrong PC clock: a clock that is minutes off should be corrected, because a larger
  tolerance also accepts expired tokens for that long.
- For Gemini key, permission or model problems (HTTP 400, 401, 403, 404) the backend log now
  includes Google's own status and message (cut to 200 characters). Other statuses log only the
  code, since those bodies could echo parts of the request.

## Version history (Phase 6 Part B)

Versions are created by the server from the document's saved state (no client-sent content), every
query filters by `owner_id` and `document_id`, and a version id of another document or user returns
404. Logs never contain version content. Cross-user tests: `test_user_b_cannot_read_create_or_restore_user_a_versions`.
Editor links accept only http, https and mailto and open with `rel="noopener noreferrer nofollow"`.

## Images in documents (Phase 7 Part 2)

Pictures are validated from their bytes (PNG, JPEG, WebP, GIF; SVG refused), limited to 5 MB, stored
in private storage and only readable by their owner through `GET /api/v1/images/{id}` (404 for
anyone else; test `test_user_b_cannot_read_user_a_images`). Responses carry `nosniff`, a
`sandbox` Content-Security-Policy and `private` caching. Documents store only the picture id, and
the editor ignores pictures with an outside address, so a document cannot make the browser contact
another site. Images are not re-encoded: metadata inside a photo (for example location) is kept.

### Clean-up of unused pictures

A worker sweep (ADR 0033) deletes pictures older than a grace period that no document, trash entry
or saved version of the same owner refers to. It has no route, so it cannot be triggered from the
browser. Every read is scoped by owner, so one user's documents never keep another user's pictures
alive (test `test_owners_never_protect_each_others_pictures`). Default mode is `dry_run` (logs counts
only). Logs never contain picture ids, names or text.

## Web research (Phase 8 Part 1)

The Research panel sends the search text to Brave and, only after the owner confirms, the question
and the titles, links and snippets of the selected results to Google Gemini; documents are never
sent. `BRAVE_API_KEY` stays in `backend/.env`. The server never opens result pages (no outgoing
requests to addresses taken from results). Result text is cleaned (tags removed, only `http`/`https`
links, capped lengths), handed to the AI as data with an instruction to ignore commands inside it,
and any citation number that does not match a selected result is removed from the answer. Both
routes need sign-in and have per-user rate limits; logs hold counts and status codes only, never the
query, snippets or answer. See ADR 0034.

## OCR (Phase 7 Part 3)

A file is sent to the AI provider (Google Gemini) only after the owner confirms in the Files page;
the server accepts the request only for the owner's own file in the `needs_ocr` state (404 for
another user, 409 otherwise) and rate-limits it. The API key stays in `backend/.env`. The model is
told to treat the file as data; its answer is stored as plain text in a new document. Logs never
contain file names, text or the file. Tests: `tests/test_ocr.py` and the isolation test list.

## Word and PDF export

Exports are produced in the browser from the open document; nothing extra is sent to the server.
Links in a Word file are limited to `http`, `https` and `mailto`; other addresses (for example
`javascript:`) are written as plain text. Pictures are fetched through the same authenticated,
owner-only image route as the editor. Exported files are ordinary downloads: they leave the app's
protection once saved.
