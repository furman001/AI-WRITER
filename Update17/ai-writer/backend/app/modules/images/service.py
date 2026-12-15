"""Use cases for images. The caller is always a verified ``Principal``."""

import hashlib
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import FileTooLargeError, InvalidFileError, NotFoundError, UnsupportedFileError
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.images import sniff_image_type
from app.infrastructure.storage import StorageAdapter, StorageError
from app.infrastructure.storage.local import make_key
from app.modules.images import repository
from app.modules.images.schemas import ImageOut

logger = get_logger(__name__)

_NOT_FOUND = "Image not found."


async def register_image(
    session: AsyncSession,
    principal: Principal,
    storage: StorageAdapter,
    *,
    data: bytes,
    max_bytes: int,
) -> ImageOut:
    """Validate, store the bytes and add the row. Commits only when everything is stored."""
    if not data:
        raise InvalidFileError("The image is empty.")
    if len(data) > max_bytes:
        raise FileTooLargeError(f"The image is larger than {max_bytes // (1024 * 1024)} MB.")
    content_type = sniff_image_type(data)
    if content_type is None:
        raise UnsupportedFileError("Only PNG, JPEG, WebP and GIF images are supported.")

    image_id = uuid.uuid4()
    key = make_key(principal.user_id, image_id)
    try:
        await storage.put(key, data)
    except StorageError:
        logger.error("image_store_failed", image_id=str(image_id))
        raise
    try:
        stored = await repository.create_image(
            session,
            principal,
            image_id=image_id,
            content_type=content_type,
            size_bytes=len(data),
            sha256=hashlib.sha256(data).hexdigest(),
            storage_key=key,
        )
        await session.commit()
    except Exception:
        await session.rollback()
        await storage.delete(key)
        raise
    return ImageOut.model_validate(stored)


async def read_image(
    session: AsyncSession, principal: Principal, storage: StorageAdapter, image_id: uuid.UUID
) -> tuple[str, bytes]:
    stored = await repository.get_image(session, principal, image_id)
    if stored is None:
        raise NotFoundError(_NOT_FOUND)
    try:
        data = await storage.get(stored.storage_key)
    except StorageError:
        raise NotFoundError("The image is no longer available.") from None
    return stored.content_type, data
