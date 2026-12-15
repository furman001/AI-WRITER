# ADR 0029: Phase 7 - PostgreSQL job queue and worker

Status: accepted

## Decision
- A `jobs` table is the queue (kind `extract_file`, status `queued/running/succeeded/failed`, attempts, `run_after`, `locked_at`, a short error code). Composite FK `(file_id, owner_id)` ties each job to the same owner's file and deletes it with the file.
- Claiming uses `SELECT ... FOR UPDATE SKIP LOCKED`, so several workers can run safely. A job "running" for more than 5 minutes is treated as abandoned and taken again.
- Bad files are expected failures: the file is marked `failed` with a stable code and the job is not retried. Unexpected exceptions are retried (up to 3 attempts, 30 s x attempt delay), then fail with `INTERNAL_ERROR`.
- The worker runs inside the API process (`JOB_WORKER_ENABLED=true`, started and stopped in the app lifespan), so there is no extra program to start on a PC. The same code runs alone with `python -m app.worker` (set `JOB_WORKER_ENABLED=false` for the API then).
- The worker lives in `app/worker`, a layer beside `api` that may import modules, infrastructure and core, because one job touches the files, jobs and documents modules and modules never import each other. `tests/test_architecture.py` gained this layer; every rule for the others is unchanged.
- The worker acts for the job's owner (a `Principal` with that user id), so every query stays owner-scoped. Logs carry job ids, attempts, file kind and error codes only: never file names or text.
- Creating the document, marking the file processed and finishing the job happen in one transaction, after locking the file row, so a file deleted meanwhile never leaves an orphan document.

## Consequences
Progress is visible through the file status (`queued`, `processing`, `processed`, `failed`); the Files page refreshes itself while anything is pending. Later job kinds (research, exports) add a `kind` and a handler; the table may then need a generic payload.
