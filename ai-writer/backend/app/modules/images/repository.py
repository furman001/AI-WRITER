"""Data access for images. Every statement is scoped by ``principal.user_id`` (the owner)."""

import uuid
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.images.models import StoredImage


async def create_image(
    session: AsyncSession,
    principal: Principal,
    *,
    image_id: uuid.UUID,
    content_type: str,
    size_bytes: int,
    sha256: str,
    storage_key: str,
) -> StoredImage:
    stored = StoredImage(
        id=image_id,
        owner_id=principal.user_id,
        content_type=content_type,
        size_bytes=size_bytes,
        sha256=sha256,
        storage_key=storage_key,
    )
    session.add(stored)
    await session.flush()
    await session.refresh(stored)
    return stored


async def get_image(
    session: AsyncSession, principal: Principal, image_id: uuid.UUID
) -> StoredImage | None:
    return (
        await session.execute(
            select(StoredImage).where(
                StoredImage.id == image_id, StoredImage.owner_id == principal.user_id
            )
        )
    ).scalar_one_or_none()


# --- clean-up (ADR 0033). Used only by the trusted worker; the owner is always explicit.


async def owners_with_images_older_than(session: AsyncSession, cutoff: datetime) -> list[uuid.UUID]:
    """Owners that have at least one picture uploaded before ``cutoff``."""
    result = await session.execute(
        select(StoredImage.owner_id).where(StoredImage.created_at < cutoff).distinct()
    )
    return list(result.scalars())


async def list_images_older_than(
    session: AsyncSession, principal: Principal, cutoff: datetime, *, limit: int
) -> list[StoredImage]:
    """The owner's oldest pictures uploaded before ``cutoff``."""
    result = await session.execute(
        select(StoredImage)
        .where(StoredImage.owner_id == principal.user_id, StoredImage.created_at < cutoff)
        .order_by(StoredImage.created_at, StoredImage.id)
        .limit(limit)
    )
    return list(result.scalars())


async def delete_image(session: AsyncSession, principal: Principal, image_id: uuid.UUID) -> None:
    await session.execute(
        delete(StoredImage).where(
            StoredImage.id == image_id, StoredImage.owner_id == principal.user_id
        )
    )
