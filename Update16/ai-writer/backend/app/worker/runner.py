import asyncio
import contextlib

from app.core.config import Settings
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.db import Database
from app.infrastructure.extraction import ExtractionError, extract
from app.infrastructure.storage import StorageAdapter, StorageError
from app.modules.documents import service as documents_service
from app.modules.files import repository as files_repository
from app.modules.jobs import repository as jobs_repository
from app.modules.jobs.models import JOB_KIND_EXTRACT_FILE

logger = get_logger(__name__)

# Waits before trying again after an unexpected failure (seconds, per attempt).
RETRY_DELAY_SECONDS = 30.0


def _title_from(filename: str) -> str:
    stem = filename.rsplit(".", 1)[0] if "." in filename else filename
    return stem.strip() or "Untitled"


async def process_next_job(database: Database, storage: StorageAdapter, settings: Settings) -> bool:
    """Run one due job. Returns False when the queue is empty.

    Expected failures (a bad file) mark the file failed with a stable code and are not retried.
    Unexpected errors are retried with a delay, then marked failed. Nothing is logged that came
    from the file: no names, no text.
    """
    async with database.session_factory() as session:
        job = await jobs_repository.claim_next(session)
        if job is None:
            return False
        job_id, owner_id, file_id, attempts = job.id, job.owner_id, job.file_id, job.attempts
        max_attempts, kind = job.max_attempts, job.kind
        principal = Principal(user_id=owner_id, email="")  # the job's owner; scopes every query
        stored = await files_repository.get_file(session, principal, file_id)
        if stored is None or kind != JOB_KIND_EXTRACT_FILE:
            await jobs_repository.mark_failed(session, job, "FILE_MISSING")
            await session.commit()
            return True
        file_kind, storage_key, file_name = stored.kind, stored.storage_key, stored.original_name
        await files_repository.mark_processing(session, principal, file_id)
        await session.commit()

    logger.info("job_started", job_id=str(job_id), attempt=attempts, file_kind=file_kind)
    failure: str | None = None
    retry = False
    extracted = None
    try:
        if attempts > max_attempts:
            raise ExtractionError("TOO_MANY_ATTEMPTS")
        data = await storage.get(storage_key)
        extracted = await asyncio.wait_for(
            asyncio.to_thread(extract, file_kind, data, max_pdf_pages=settings.max_pdf_pages),
            timeout=settings.extract_timeout_seconds,
        )
    except ExtractionError as exc:
        failure = exc.code
    except TimeoutError:
        failure = "TIMEOUT"
    except StorageError:
        failure = "FILE_MISSING"
    except Exception as exc:
        logger.error("job_crashed", job_id=str(job_id), error_type=type(exc).__name__)
        failure, retry = "INTERNAL_ERROR", attempts < max_attempts

    async with database.session_factory() as session:
        job = await jobs_repository.get_job(session, job_id)
        if job is None:  # the file (and its job) were deleted while we worked
            return True
        # Lock the file row: if it was deleted meanwhile, no document is created.
        current = await files_repository.get_file(session, principal, file_id, lock=True)
        if current is None:
            await session.rollback()
            return True
        if extracted is not None and failure is None:
            try:
                document = await documents_service.import_document(
                    session, principal, _title_from(file_name), extracted.content
                )
            except ValueError:
                failure = "TOO_LARGE"
            else:
                await files_repository.mark_processed(
                    session,
                    principal,
                    file_id,
                    document_id=document.id,
                    page_count=extracted.page_count,
                )
                await jobs_repository.mark_succeeded(session, job)
                await session.commit()
                logger.info("job_done", job_id=str(job_id))
                return True
        assert failure is not None
        if retry:
            await files_repository.mark_processing(session, principal, file_id)
            await jobs_repository.requeue(
                session, job, delay_seconds=RETRY_DELAY_SECONDS * attempts, code=failure
            )
        else:
            await files_repository.mark_failed(session, principal, file_id, failure)
            await jobs_repository.mark_failed(session, job, failure)
        await session.commit()
        logger.info("job_failed", job_id=str(job_id), code=failure, will_retry=retry)
        return True


async def run_forever(
    database: Database, storage: StorageAdapter, settings: Settings, stop: asyncio.Event
) -> None:
    """Poll the queue until ``stop`` is set. Never raises: a broken database just waits."""
    logger.info("worker_started")
    while not stop.is_set():
        worked = False
        try:
            worked = await process_next_job(database, storage, settings)
        except Exception as exc:
            logger.error("worker_error", error_type=type(exc).__name__)
        if not worked:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=settings.job_poll_seconds)
    logger.info("worker_stopped")
