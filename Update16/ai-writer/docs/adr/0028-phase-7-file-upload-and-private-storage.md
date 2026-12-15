# ADR 0028: Phase 7 - file upload, private storage and text extraction

Status: accepted

## Decision
- Accepted types (allow-list by extension, then a content check): `.txt`, `.md`/`.markdown`, `.docx`, `.pdf` with selectable text. Everything else is refused with 415. Images and OCR (D13) are not part of this update.
- Upload is a raw request body (`POST /api/v1/files`, name in the `X-Filename` header, percent-encoded). No multipart package is needed, the size limit is enforced while streaming, and the name stays out of the URL so web-server access logs never record it.
- Validation: size (default 10 MB, `MAX_UPLOAD_BYTES`), empty file, signature (`%PDF-`; `.docx` must be a zip with `word/document.xml`; text must have no NUL bytes), `.docx` zip-bomb limits (100 MB uncompressed, 2000 parts) and macro parts refused, encrypted or corrupt PDFs refused, PDFs over 100 pages refused, PDFs with no text (scans) refused with `NO_TEXT`.
- Storage goes through `StorageAdapter` (`put/get/delete`). The only adapter now is a local private folder (`STORAGE_DIR`, default `backend/storage`, git-ignored, never served). Keys are `{owner_id}/{file_id}` made by the server and validated against a UUID pattern; the user's file name is display metadata only. A Supabase Storage adapter replaces it at deployment (that needs the service-role key, which stays server-side).
- `files` table: owner-scoped, composite FK `(document_id, owner_id)` to the document made from the file (`ON DELETE SET NULL (document_id)`: deleting the document keeps the file).
- Extraction (pypdf, python-docx; pure functions in `infrastructure/extraction`) turns a file into editor JSON; the worker creates a normal document from it (title = file name without extension). Documents over the 1 MB content limit fail with `TOO_LARGE`.
- Routes (all `user_scoped`, isolation-tested): upload, list, read, download, delete. Download is always `attachment`, `application/octet-stream`, `nosniff`, `no-store`.
- Deleting a file removes the original and its row, not the document made from it.

## Known limits
- Urdu text in PDFs can come out reversed or garbled (a limit of text extraction from PDFs); Word files are reliable.
- A parser that hangs past the 20 s timeout is abandoned but its thread cannot be killed; the size, page and zip limits bound the work.
- No per-user quota on the number of files yet (single-user release).
