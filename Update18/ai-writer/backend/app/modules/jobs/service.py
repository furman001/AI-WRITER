import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.jobs import repository
from app.modules.jobs.models import JOB_KIND_EXTRACT_FILE, JOB_KIND_OCR_FILE, Job


async def enqueue_extraction(
    session: AsyncSession, principal: Principal, file_id: uuid.UUID
) -> Job:
    """Queue text extraction for a file. Does not commit: the caller commits with the file."""
    return await repository.enqueue(session, principal, file_id=file_id, kind=JOB_KIND_EXTRACT_FILE)


async def enqueue_ocr(session: AsyncSession, principal: Principal, file_id: uuid.UUID) -> Job:
    """Queue reading a file with AI (OCR). Does not commit."""
    return await repository.enqueue(session, principal, file_id=file_id, kind=JOB_KIND_OCR_FILE)
