"""Removing pictures that nothing uses any more (ADR 0033).

A picture is "in use" when its id appears in any of the owner's documents (the trash included)
or in any of their saved versions. Pictures younger than the grace period are never touched, so a
picture that was just pasted and not yet saved is safe. Nothing here logs names or text: only
counts.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.core.config import Settings
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.db import Database
from app.infrastructure.storage import StorageAdapter, StorageError
from app.modules.documents import repository as documents_repository
from app.modules.images import repository as images_repository

logger = get_logger(__name__)

BATCH_SIZE = 500


@dataclass
class CleanupResult:
    checked: int = 0
    unused: int = 0
    removed: int = 0
    failed: int = 0


async def cleanup_unused_images(
    database: Database,
    storage: StorageAdapter,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> CleanupResult:
    """One sweep over every owner. In ``dry_run`` mode nothing is deleted."""
    result = CleanupResult()
    mode = settings.image_cleanup_mode
    if mode == "off":
        return result
    cutoff = (now or datetime.now(UTC)) - timedelta(hours=settings.image_cleanup_grace_hours)
    async with database.session_factory() as session:
        owners = await images_repository.owners_with_images_older_than(session, cutoff)
    for owner_id in owners:
        principal = Principal(user_id=owner_id, email="")  # scopes every query to this owner
        async with database.session_factory() as session:
            images = await images_repository.list_images_older_than(
                session, principal, cutoff, limit=BATCH_SIZE
            )
            for image in images:
                result.checked += 1
                if await documents_repository.image_is_referenced(session, principal, image.id):
                    continue
                result.unused += 1
                if mode != "on":
                    continue
                try:
                    await storage.delete(image.storage_key)  # the file first, then the row
                except StorageError:
                    result.failed += 1  # the row stays, so the next sweep tries again
                    continue
                await images_repository.delete_image(session, principal, image.id)
                await session.commit()
                result.removed += 1
    logger.info(
        "image_cleanup_done",
        mode=mode,
        checked=result.checked,
        unused=result.unused,
        removed=result.removed,
        failed=result.failed,
    )
    return result
