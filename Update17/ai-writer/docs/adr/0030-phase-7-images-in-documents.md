# ADR 0030: Phase 7 - Images in documents

Status: accepted

## Decision
- Pictures are a separate `images` table (migration 0008), not rows in `files`: they are not processed by the job queue and must not appear in the Files list. Columns: owner, sniffed `content_type`, size, sha256, private `storage_key`. Composite uniqueness `(id, owner_id)`; the bytes go through the same `StorageAdapter` (key `{owner_id}/{image_id}`).
- Allowed: PNG, JPEG, WebP, GIF, up to `MAX_IMAGE_BYTES` (5 MB). The type is decided from the first bytes, never from the file name or the `Content-Type` header. **SVG is refused** (it can carry scripts). Images are stored exactly as uploaded: they are not re-encoded or stripped of metadata (that would need an image library, not approved).
- API: `POST /api/v1/images` (raw body) and `GET /api/v1/images/{id}` (owner only; another user's id is 404). The response uses the stored type, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private`. There is no public URL.
- A document keeps only `{type: "image", attrs: {imageId, alt}}`, never an address. The editor fetches the bytes through the API with the sign-in token and shows a local blob URL. HTML with an outside `src` (web address or inline data) is ignored, so a document can never make the browser contact another site.
- The editor accepts pictures from a toolbar button, paste and drag-and-drop, with an editable description (alt text). New dependency: `@tiptap/extension-image` (official, same version line as the other Tiptap packages).
- TXT and Markdown export write `[image: description]` (or `[image]`); picture files are not exported.

## Known limits
- A picture is not deleted when it is removed from a document or when the document is deleted (versions may still use it). A clean-up job for unused images is future work.
- No per-user storage quota yet.
- Search does not index picture descriptions.
