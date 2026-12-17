import asyncio
import contextlib
import time

from app.core.config import Settings
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.ai import AiOutputTooLongError, AiProvider, AiProviderError
from app.infrastructure.db import Database
from app.infrastructure.extraction import ExtractionError, count_pdf_pages, extract
from app.infrastructure.extraction.common import ExtractedDocument, document
from app.infrastructure.images import sniff_image_type
from app.infrastructure.storage import StorageAdapter, StorageError
from app.modules.documents import service as documents_service
from app.modules.files import repository as files_repository
from app.modules.jobs import repository as jobs_repository
from app.modules.jobs.models import JOB_KIND_EXTRACT_FILE, JOB_KIND_OCR_FILE
from app.worker.cleanup import cleanup_unused_images
from app.worker.ocr import OCR_PROMPT, OCR_SYSTEM, blocks_from_text

logger = get_logger(__name__)

# Waits before trying again after an unexpected failure (seconds, per attempt).
RETRY_DELAY_SECONDS = 30.0


def _title_from(filename: str) -> str:
    stem = filename.rsplit(".", 1)[0] if "." in filename else filename
    return stem.strip() or "Untitled"


def _ocr_failure_code(exc: AiProviderError) -> str:
    """A stable, safe code for the file row. Never contains text from the file."""
    if isinstance(exc, AiOutputTooLongError):
        return "OCR_TOO_LONG"
    if exc.status == 429:
        return "OCR_RATE_LIMITED"
    if exc.status in {400, 401, 403, 404}:
        return "OCR_REJECTED"
    return "OCR_FAILED"


async def _read_with_ai(
    provider: AiProvider | None, settings: Settings, file_kind: str, data: bytes
) -> ExtractedDocument:
    """OCR one file. Raises ``ExtractionError`` with an ``OCR_*`` code on expected problems."""
    if provider is None:
        raise ExtractionError("OCR_UNAVAILABLE")
    page_count: int | None = None
    if file_kind == "pdf":
        mime_type = "application/pdf"
        try:
            page_count = await asyncio.to_thread(
                count_pdf_pages, data, max_pages=settings.max_ocr_pages
            )
        except ExtractionError as exc:
            raise ExtractionError(
                "OCR_TOO_MANY_PAGES" if exc.code == "TOO_MANY_PAGES" else exc.code
            ) from None
    else:
        sniffed = sniff_image_type(data)
        if sniffed is None:
            raise ExtractionError("CORRUPT_FILE")
        mime_type = sniffed
    try:
        text = await asyncio.wait_for(
            provider.read_file(
                system=OCR_SYSTEM, prompt=OCR_PROMPT, data=data, mime_type=mime_type
            ),
            timeout=settings.ocr_timeout_seconds,
        )
    except TimeoutError:
        raise ExtractionError("OCR_TIMEOUT") from None
    except AiProviderError as exc:
        logger.warning("ocr_provider_failed", provider=provider.name, reason=str(exc))
        raise ExtractionError(_ocr_failure_code(exc)) from None
    blocks = blocks_from_text(text)
    if not blocks:
        raise ExtractionError("OCR_NO_TEXT")
    return ExtractedDocument(document(blocks), page_count=page_count)


async def process_next_job(
    database: Database,
    storage: StorageAdapter,
    settings: Settings,
    ai_provider: AiProvider | None = None,
) -> bool:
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
        if stored is None or kind not in {JOB_KIND_EXTRACT_FILE, JOB_KIND_OCR_FILE}:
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
        if kind == JOB_KIND_OCR_FILE:
            extracted = await _read_with_ai(ai_provider, settings, file_kind, data)
        else:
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
        # OCR is never retried on its own: every try sends the file to the AI provider again.
        failure = "INTERNAL_ERROR"
        retry = attempts < max_attempts and kind == JOB_KIND_EXTRACT_FILE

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
        if kind == JOB_KIND_OCR_FILE:
            # The file goes back to "waiting for OCR" with the reason, so the owner can try again.
            await files_repository.mark_needs_ocr(session, principal, file_id, failure)
            await jobs_repository.mark_failed(session, job, failure)
        elif failure == "NO_TEXT" and file_kind == "pdf":
            # No selectable text: a scan. Offer OCR instead of failing.
            await files_repository.mark_needs_ocr(session, principal, file_id, failure)
            await jobs_repository.mark_succeeded(session, job)
        elif retry:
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
    database: Database,
    storage: StorageAdapter,
    settings: Settings,
    stop: asyncio.Event,
    ai_provider: AiProvider | None = None,
) -> None:
    """Poll the queue until ``stop`` is set. Never raises: a broken database just waits."""
    logger.info("worker_started")
    interval = settings.image_cleanup_interval_hours * 3600
    next_cleanup = 0.0  # the first sweep runs soon after start, then once per interval
    while not stop.is_set():
        worked = False
        if settings.image_cleanup_mode != "off" and time.monotonic() >= next_cleanup:
            next_cleanup = time.monotonic() + interval
            try:
                await cleanup_unused_images(database, storage, settings)
            except Exception as exc:
                logger.error("image_cleanup_error", error_type=type(exc).__name__)
        try:
            worked = await process_next_job(database, storage, settings, ai_provider)
        except Exception as exc:
            logger.error("worker_error", error_type=type(exc).__name__)
        if not worked:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=settings.job_poll_seconds)
    logger.info("worker_stopped")
