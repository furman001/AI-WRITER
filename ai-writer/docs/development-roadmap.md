# Development Roadmap

Legend: ✅ done · ⏭ next · ⬜ planned

| Phase | Scope | Depends on | Exit criteria |
|---|---|---|---|
| 0 ✅ | Architecture and planning, ADRs, decisions D1-D15 | n/a | Approved specification |
| 1 ✅ | **Foundation**: repo, FastAPI skeleton, async DB + Alembic baseline, error/logging/health, React shell, EN/UR + RTL, CI, tests | 0 | Backend and frontend run, test and build (this ZIP) |
| 2 ⏭ | Database and authentication: profiles, settings, Supabase Auth, JWT verification, principal, signup restriction, cross-user isolation tests; **decide D16 (enforceable RLS)** | 1 | A restricted user can sign in; every route classified and isolated |
| 3 ⬜ | App shell with real data: auth screens, protected routes, dashboard on user data, generated API client types | 2 | Authenticated navigation |
| 4 ⬜ | Core document management: documents, folders, trash, autosave endpoint with revision conflicts, search | 2, 3 | Create/edit/save/delete with ownership |
| 5 ⬜ | AI writing engine: provider interface + first provider (D3), prompts, structured output, usage metering, streaming | 4 | Validated proposals; nothing applied automatically |
| 6 ⬜ | Rich-text editor and revisions: toolbar, selection-scoped AI actions, accept/reject/regenerate, version history, TXT/Markdown export, RTL editing | 4, 5 | Edits touch only the selection; recovery works |
| 7 ⬜ | File upload and processing: **job framework first**, private storage, validation, pypdf/python-docx extraction | 4 | Originals preserved; progress visible |
| 8 ⬜ | Research and long-form: search provider (D6), sources, citations, projects, outlines, glossary | 5, 7 | Every claim links to an inspectable source |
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
| D6 | Web-search provider | Phase 8 |
| D13 | OCR | Phase 7 (deferred) |
| D16 | Enforceable RLS for backend queries (security.md section 2) | Start of Phase 2 |
| D17 | Confirm RTL **document** editing and export are required (assumed yes) | Phase 6 |
| D18 | Which Supabase connection mode and project to use (database.md section 6) | Phase 2 |
