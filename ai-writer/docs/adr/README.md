# Architecture Decision Records

Format: Context, Decision, Consequences. Status values: Accepted, Proposed, Superseded.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-modular-monolith.md) | Modular monolith | Accepted |
| [0002](0002-react-typescript-vite-single-page-app-with-tai.md) | React + TypeScript + Vite single-page app with Tailwind and shadcn/ui-style components | Accepted |
| [0003](0003-fastapi-pydantic-v2-and-python-3-12.md) | FastAPI, Pydantic v2 and Python 3.12 | Accepted |
| [0004](0004-async-sqlalchemy-2-with-asyncpg-alembic-owns-the.md) | Async SQLAlchemy 2 with asyncpg; Alembic owns the schema | Accepted |
| [0005](0005-supabase-postgresql-as-the-cloud-database-d1.md) | Supabase PostgreSQL as the cloud database (D1) | Accepted |
| [0006](0006-supabase-auth-with-backend-side-jwt-verification.md) | Supabase Auth with backend-side JWT verification (Phase 2) | Accepted |
| [0007](0007-authorization-boundary-is-the-backend-s-repository.md) | Authorization boundary is the backend's repository layer; RLS is deny-all against the Data API (correction) | Accepted |
| [0008](0008-owner-id-tenancy-now-workspaces-later-d7.md) | `owner_id` tenancy now, workspaces later (D7) | Accepted |
| [0009](0009-private-object-storage-behind-a-storageadapter-ph.md) | Private object storage behind a StorageAdapter (Phase 7) | Accepted |
| [0010](0010-postgresql-backed-job-queue-d2.md) | PostgreSQL-backed job queue (D2) | Accepted |
| [0011](0011-tiptap-with-prosemirror-json-as-the-canonical-docu.md) | Tiptap with ProseMirror JSON as the canonical document format | Accepted |
| [0012](0012-working-copy-with-revision-counter-plus-immutable.md) | Working copy with revision counter plus immutable version checkpoints (D11) | Accepted |
| [0013](0013-provider-neutral-ai-architecture-d3.md) | Provider-neutral AI architecture (D3) | Accepted |
| [0014](0014-pdf-libraries-pypdf-to-read-weasyprint-to-write.md) | PDF libraries: pypdf to read, WeasyPrint to write; avoid PyMuPDF (D4) | Accepted (subject to Phase 9 rendering test) |
| [0015](0015-english-and-urdu-interface-with-rtl-from-the-start.md) | English and Urdu interface with RTL from the start (D14) | Accepted |
| [0016](0016-uniform-json-envelopes-with-runtime-validation-on.md) | Uniform JSON envelopes with runtime validation on the client | Accepted |
| [0017](0017-layered-imports-enforced-by-a-test.md) | Layered imports enforced by a test | Accepted |
| [0018](0018-billing-subscriptions-and-teams-are-not-scaffolde.md) | Billing, subscriptions and teams are not scaffolded | Accepted |
| [0019](0019-typescript-pinned-to-the-6-x-line.md) | TypeScript pinned to the 6.x line | Accepted |
| [0020](0020-phase-2-identity-and-sign-in.md) | Phase 2 identity: profiles, JWKS verification, e-mail allow-list | Accepted |
| [0021](0021-phase-3-documents-and-basic-editor.md) | Phase 3 documents and a basic editor (pulled forward) | Accepted |
| [0022](0022-phase-4-search-and-flat-folders.md) | Phase 4 search, duplicate and flat folders | Accepted |
| [0023](0023-phase-5-ai-writing-with-a-provider-interface.md) | Phase 5 AI writing with a provider interface (D3) | Accepted |
| [0024](0024-phase-6a-editor-toolbar-and-text-direction.md) | Phase 6 Part A editor toolbar, counts, text direction | Accepted |
| [0025](0025-phase-6a2-word-style-editor-features.md) | Phase 6 A2 Word-style editor features | Accepted |
| [0026](0026-phase-6b-document-version-history.md) | Phase 6 Part B document version history | Accepted |
| [0027](0027-phase-6c-export-txt-markdown.md) | Phase 6 C TXT and Markdown export in the browser | Accepted |
| [0028](0028-phase-7-file-upload-and-private-storage.md) | Phase 7 file upload, private storage, extraction | Accepted |
| [0029](0029-phase-7-postgresql-job-queue-and-worker.md) | Phase 7 PostgreSQL job queue and worker | Accepted |
| [0030](0030-phase-7-images-in-documents.md) | Phase 7 images in documents | Accepted |
| [0031](0031-phase-7-ocr-with-gemini.md) | Phase 7 OCR with the AI provider (D13) | Accepted |
| [0032](0032-phase-8-word-and-pdf-export.md) | Word and PDF export | Accepted |
| [0033](0033-phase-8-unused-image-cleanup.md) | Clean-up of unused pictures | Accepted |
| [0034](0034-phase-8-web-research-with-brave.md) | Web research with Brave Search (D6) | Accepted |

Open decisions (not yet ADRs): D3 AI provider, D5 hosting, D6 search provider, D16 enforceable RLS, D17 RTL document editing/export, D18 Supabase connection mode. See ../development-roadmap.md.
