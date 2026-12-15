"""Data access for images. Every statement is scoped by ``principal.user_id`` (the owner)."""

import uuid

from sqlalchemy import select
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
