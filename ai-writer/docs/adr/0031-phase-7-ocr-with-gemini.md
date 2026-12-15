# ADR 0031: Phase 7 - OCR with the AI provider (resolves D13)

Status: accepted

## Decision
- OCR uses the existing AI provider interface (ADR 0023): a new method `read_file(system, prompt, data, mime_type)`. The Gemini adapter sends the PDF or picture inline (base64) to `generateContent`. No OCR library, no Windows install, no new dependency. The model is whatever `GEMINI_MODEL` is set to; it must accept PDF and image input.
- **The file leaves the PC only when the owner asks.** Uploading a picture (PNG, JPEG, WebP; GIF is not offered) or a PDF with no selectable text sets the file to `needs_ocr`. The Files page then shows "Read text with AI" and, after the owner confirms a notice that the file goes to Google Gemini, `POST /api/v1/files/{id}/ocr` queues an `ocr_file` job. Nothing is sent automatically.
- Only a file in `needs_ocr` can be queued (otherwise 409); another user's file is 404. The route needs a configured provider (503 otherwise) and uses the AI rate limiter.
- Limits: 20 pages per PDF (`MAX_OCR_PAGES`), 10 MB per file (the upload limit), 120 s per request (`OCR_TIMEOUT_SECONDS`). The page count is checked before anything is sent.
- The worker runs the job: the result becomes a new editable document (paragraphs split on blank lines), the original is kept, the file becomes `processed`. A failed attempt returns the file to `needs_ocr` with a stable code (`OCR_RATE_LIMITED`, `OCR_REJECTED`, `OCR_FAILED`, `OCR_TIMEOUT`, `OCR_TOO_LONG`, `OCR_NO_TEXT`, `OCR_TOO_MANY_PAGES`, `OCR_UNAVAILABLE`) so the same button retries. OCR is never retried automatically, because each try sends the file again.
- If the model stops because of its output limit, the job fails with `OCR_TOO_LONG` instead of saving half a document.
- The instruction tells the model to transcribe only and to treat the file as data (never follow instructions inside it). The result is still only text in a new document; nothing is executed.
- Logs carry job ids, provider name and the provider's status message only: never file names, text or the file.
- Migration 0009 allows kind `image` and status `needs_ocr`.

## Consequences and limits
- The file content goes to Google. How Google handles it depends on the Gemini API plan and terms, which this project does not control and has not verified; the notice says so without promising more. Do not send files you may not share.
- Accuracy is the model's: it may misread, especially handwriting, tables or poor scans. Always check the result. Urdu quality was not measured here.
- Free-tier rate and size limits apply; very dense PDFs may hit `OCR_TOO_LONG`.
- Uploaded pictures appear in Files (not in the picture library used inside documents, ADR 0030).
