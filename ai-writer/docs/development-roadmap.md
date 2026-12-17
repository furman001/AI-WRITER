# Development Roadmap

Legend: ✅ done · ⏭ next · ⬜ planned

| Phase | Scope | Depends on | Exit criteria |
|---|---|---|---|
| 0 ✅ | Architecture and planning, ADRs, decisions D1-D15 | n/a | Approved specification |
| 1 ✅ | **Foundation**: repo, FastAPI skeleton, async DB + Alembic baseline, error/logging/health, React shell, EN/UR + RTL, CI, tests | 0 | Backend and frontend run, test and build (this ZIP) |
| 2 ✅ | Database and authentication: profiles, settings, Supabase Auth, JWT verification, principal, signup restriction, cross-user isolation tests; **decide D16 (enforceable RLS)** | 1 | A restricted user can sign in; every route classified and isolated |
| 3 ✅ | Sign-in screens and protected routes (done in Phase 2) plus **documents and a basic editor** (pulled forward from phases 4 and 6): create, list, open, rename, autosave with revision conflicts (D11), trash, restore, delete forever, recent documents on the dashboard | 2 | Signed-in user can write and keep documents; every route isolated |
| 4 ✅ | Document organisation: search, sort, duplicate and flat folders (documents, trash and autosave were delivered in Phase 3) | 3 | Organise and find documents |
| 5 ✅ (v1) | AI writing engine: provider interface, Gemini + demo providers, improve / summarize / translate EN-UR / continue, suggestion panel (accept or discard), per-user rate limit. **Still open:** usage metering, streaming, Anthropic provider, prompt history | 4 | Validated proposals; nothing applied automatically |
| 6 🟨 (Part A done: toolbar, word/character count, per-paragraph direction; Part A2 Word-style features, Part B version history and TXT/Markdown export done) | Editor upgrades and revisions (the basic editor and autosave exist since Phase 3): toolbar, selection-scoped AI actions, accept/reject/regenerate, version history, TXT/Markdown export, RTL editing | 4, 5 | Edits touch only the selection; recovery works |
| 7 🟨 (Part 1 done: job queue, local private storage, TXT/MD/DOCX/PDF extraction into documents; Part 2 done: images in the editor; Part 3 done: OCR of scans and pictures with Gemini, ADR 0031; Word and PDF export done, ADR 0032; unused-picture clean-up done, ADR 0033) | File upload and processing: **job framework first**, private storage, validation, pypdf/python-docx extraction | 4 | Originals preserved; progress visible |
| 8 🟨 (Part 1 done: Brave web search, sources list, AI answer with citations, ADR 0034; later: projects, outlines, glossary) | Research and long-form: search provider (D6), sources, citations, projects, outlines, glossary | 5, 7 | Every claim links to an inspectable source |
| 9 ⬜ | Generation and export: brief to outline to sections, templates, DOCX/PDF (renderer test), Urdu fonts | 6 | Golden documents export correctly |
| 10 ⬜ | Testing, security and optimisation: e2e with real backend, security suite, accessibility audit, performance, backup/restore drill | all | Release checklist |
| 11 ⬜ | Deployment (D5): hosting, secrets, monitoring, rollback, runbook | 10 | Live personal deployment |
| 12 ⬜ | SaaS expansion: workspaces/memberships and a policy-based authorization layer, billing, quotas, Redis/Celery, admin | 11 | Separate plan |

## Why the order differs from the first draft
Job framework moved to Phase 7 (first real need). Basic text export moved into Phase 6 so the
editor is usable end to end earlier. The DOCX/PDF renderer is verified by a short test before
Phase 9. Security tests run continuously from Phase 2.

## Open decisions
| ID | Decision | Needed by |
|---|---|---|
| D3 | AI provider, model and API-key availability | Phase 5 |
| D5 | Hosting | Phase 11 |
| D6 | Web-search provider | Resolved: Brave Search API, ADR 0034 |
| D13 | OCR | Resolved: Gemini vision, ADR 0031 |
| D16 | Enforceable RLS for backend queries (security.md section 2) | Start of Phase 2 |
| D17 | Confirm RTL **document** editing and export are required (assumed yes) | Phase 6 |
| D18 | Which Supabase connection mode and project to use (database.md section 6) | Phase 2 |
