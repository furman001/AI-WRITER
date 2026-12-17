# ADR 0033: Clean-up of unused pictures

Status: accepted

## Decision
- Pictures stay in private storage and in the `images` table after they are removed from a document (ADR 0030). A sweep inside the job worker removes the ones nothing uses any more.
- **In use** means the picture's id appears anywhere in the JSON of one of the owner's documents (the trash included) or of any of their saved versions (up to 50 per document). A picture used only by an old version is kept, so restoring that version never shows a broken picture. The search looks for the id as text anywhere in the JSON, so it errs on the side of keeping.
- **Grace period**: a picture uploaded less than `IMAGE_CLEANUP_GRACE_HOURS` (default 24) ago is never examined. This protects a picture that was just pasted and is not saved yet.
- **Mode** `IMAGE_CLEANUP_MODE`: `dry_run` (default) only logs counts, `on` deletes, `off` does nothing. The owner switches to `on` after comparing the counts with what is expected.
- **Order of deletion**: the stored file first, then the database row, one picture at a time. If removing the file fails the row stays and the next sweep tries again. Removing a missing file is not an error.
- **Schedule**: the worker runs one sweep soon after it starts and then every `IMAGE_CLEANUP_INTERVAL_HOURS` (default 24). The design first proposed a new job kind; the `jobs` table is tied to uploaded files (`file_id NOT NULL`), so a job would have needed a schema change. A periodic task in the worker loop gives the same result without one. The timer lives in memory, so a restart runs another sweep; the grace period makes that harmless.
- **Owner scoping**: the sweep lists owners that have old pictures, then works on one owner at a time. Every query that reads documents, versions or pictures is filtered by that owner, so one user's documents never keep another user's pictures alive, and the other way round (test `test_owners_never_protect_each_others_pictures`).
- No route, no UI, no schema change, no new dependency. Nobody can trigger it from the browser.
- Logs hold only counts (`checked`, `unused`, `removed`, `failed`), never names, ids or text.

## Limits (known)
- Only editor pictures are cleaned. Uploaded files and OCR originals are not touched.
- Space used by old versions is not reclaimed beyond the existing 50-version limit.
- The search scans document and version JSON per picture. That is fine for personal use; a large multi-user deployment would want an index of picture references (a future decision).
- The sweep handles at most 500 pictures per owner per run; the rest wait for the next run.
- A picture can only be removed once it is older than the grace period and referenced nowhere. A very unlikely race (an old picture copied into another document at the very moment of the sweep) is not locked against.
