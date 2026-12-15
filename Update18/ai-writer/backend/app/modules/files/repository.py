"""Data access for files. Every statement is scoped by ``principal.user_id`` (the owner)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.files.models import StoredFile

LIST_LIMIT = 200


async def list_files(session: AsyncSession, principal: Principal) -> list[StoredFile]:
    result = await session.execute(
        select(StoredFile)
        .where(StoredFile.owner_id == principal.user_id)
        .order_by(StoredFile.created_at.desc(), StoredFile.id)
        .limit(LIST_LIMIT)
    )
    return list(result.scalars())


async def get_file(
    session: AsyncSession, principal: Principal, file_id: uuid.UUID, *, lock: bool = False
) -> StoredFile | None:
    statement = (
        select(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .execution_options(populate_existing=True)
    )
    if lock:
        statement = statement.with_for_update()
    return (await session.execute(statement)).scalar_one_or_none()


async def create_file(
    session: AsyncSession,
    principal: Principal,
    *,
    file_id: uuid.UUID,
    original_name: str,
    kind: str,
    size_bytes: int,
    sha256: str,
    storage_key: str,
    status: str = "queued",
) -> StoredFile:
    stored = StoredFile(
        id=file_id,
        owner_id=principal.user_id,
        original_name=original_name,
        kind=kind,
        size_bytes=size_bytes,
        sha256=sha256,
        storage_key=storage_key,
        status=status,
    )
    session.add(stored)
    await session.flush()
    await session.refresh(stored)
    return stored


async def delete_file(
    session: AsyncSession, principal: Principal, file_id: uuid.UUID
) -> str | None:
    """Delete the row; returns the storage key so the caller can remove the bytes."""
    result = await session.execute(
        delete(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .returning(StoredFile.storage_key)
    )
    return result.scalar_one_or_none()


async def mark_processing(session: AsyncSession, principal: Principal, file_id: uuid.UUID) -> None:
    await session.execute(
        update(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .values(status="processing", error_code=None)
    )


async def mark_processed(
    session: AsyncSession,
    principal: Principal,
    file_id: uuid.UUID,
    *,
    document_id: uuid.UUID,
    page_count: int | None,
) -> None:
    await session.execute(
        update(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .values(
            status="processed",
            error_code=None,
            document_id=document_id,
            page_count=page_count,
            processed_at=datetime.now(UTC),
        )
    )


async def mark_queued(session: AsyncSession, principal: Principal, file_id: uuid.UUID) -> None:
    await session.execute(
        update(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .values(status="queued", error_code=None)
    )


async def mark_needs_ocr(
    session: AsyncSession, principal: Principal, file_id: uuid.UUID, error_code: str | None
) -> None:
    """Back to 'waiting for OCR'. ``error_code`` says why the last attempt (if any) did not work."""
    await session.execute(
        update(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .values(status="needs_ocr", error_code=error_code[:50] if error_code else None)
    )


async def mark_failed(
    session: AsyncSession, principal: Principal, file_id: uuid.UUID, error_code: str
) -> None:
    await session.execute(
        update(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.owner_id == principal.user_id)
        .values(status="failed", error_code=error_code[:50], processed_at=datetime.now(UTC))
    )
