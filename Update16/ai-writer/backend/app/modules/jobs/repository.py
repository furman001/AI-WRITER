"""Queue operations. Enqueue is owner-scoped; claiming is done by the trusted worker."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.jobs.models import Job

# A job "running" for longer than this was abandoned (the worker stopped): it may be taken again.
STALE_AFTER = timedelta(minutes=5)


async def enqueue(
    session: AsyncSession, principal: Principal, *, file_id: uuid.UUID, kind: str
) -> Job:
    job = Job(owner_id=principal.user_id, file_id=file_id, kind=kind)
    session.add(job)
    await session.flush()
    await session.refresh(job)
    return job


async def claim_next(session: AsyncSession, *, now: datetime | None = None) -> Job | None:
    """Take the oldest due job. ``SKIP LOCKED`` lets several workers run without clashing."""
    moment = now or datetime.now(UTC)
    result = await session.execute(
        select(Job)
        .where(
            or_(
                and_(Job.status == "queued", Job.run_after <= moment),
                and_(Job.status == "running", Job.locked_at < moment - STALE_AFTER),
            )
        )
        .order_by(Job.run_after, Job.created_at, Job.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    job = result.scalar_one_or_none()
    if job is None:
        return None
    job.status = "running"
    job.locked_at = moment
    job.attempts += 1
    await session.flush()
    return job


async def mark_succeeded(session: AsyncSession, job: Job) -> None:
    job.status = "succeeded"
    job.locked_at = None
    job.last_error = None
    await session.flush()


async def mark_failed(session: AsyncSession, job: Job, code: str) -> None:
    job.status = "failed"
    job.locked_at = None
    job.last_error = code[:50]
    await session.flush()


async def requeue(session: AsyncSession, job: Job, *, delay_seconds: float, code: str) -> None:
    job.status = "queued"
    job.locked_at = None
    job.last_error = code[:50]
    job.run_after = datetime.now(UTC) + timedelta(seconds=delay_seconds)
    await session.flush()


async def get_job(session: AsyncSession, job_id: uuid.UUID) -> Job | None:
    return (
        await session.execute(
            select(Job).where(Job.id == job_id).execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
