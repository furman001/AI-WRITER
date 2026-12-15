"""Use cases for uploaded files. The caller is always a verified ``Principal``."""

import hashlib
import re
import unicodedata
import uuid
from pathlib import PurePosixPath, PureWindowsPath

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import (
    ConflictError,
    FileTooLargeError,
    InvalidFileError,
    NotFoundError,
    UnsupportedFileError,
)
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.extraction import kind_for_filename, validate_signature
from app.infrastructure.storage import StorageAdapter, StorageError
from app.infrastructure.storage.local import make_key
from app.modules.files import repository
from app.modules.files.schemas import DeletedFile, FileOut

logger = get_logger(__name__)

_NOT_FOUND = "File not found."
MAX_NAME_LENGTH = 255


def clean_filename(raw: str) -> str:
    """A display-only name: no directories, no control or bidi-override characters."""
    name = PureWindowsPath(PurePosixPath(raw.strip()).name).name
    name = unicodedata.normalize("NFC", name)
    name = "".join(
        ch for ch in name if unicodedata.category(ch) not in {"Cc", "Cf", "Cs", "Co", "Cn"}
    )
    name = re.sub(r"\s+", " ", name).strip(" .")
    if len(name) > MAX_NAME_LENGTH:
        stem, dot, extension = name.rpartition(".")
        name = (
            (stem[: MAX_NAME_LENGTH - len(extension) - 1] + dot + extension)
            if dot
            else name[:MAX_NAME_LENGTH]
        )
    return name


async def register_upload(
    session: AsyncSession,
    principal: Principal,
    storage: StorageAdapter,
    *,
    filename: str,
    data: bytes,
    max_bytes: int,
) -> FileOut:
    """Validate, store the original and add its row. Does not commit (the API also queues a job)."""
    name = clean_filename(filename)
    kind = kind_for_filename(name) if name else None
    if kind is None:
        raise UnsupportedFileError(
            "This file type is not supported. "
            "Upload a .txt, .md, .docx, .pdf, .png, .jpg or .webp file."
        )
    if len(data) > max_bytes:
        raise FileTooLargeError(f"The file is larger than {max_bytes // (1024 * 1024)} MB.")
    if not validate_signature(kind, data):
        raise InvalidFileError("The file is empty, damaged or does not match its type.")

    file_id = uuid.uuid4()
    key = make_key(principal.user_id, file_id)
    try:
        await storage.put(key, data)
    except StorageError:
        logger.error("file_store_failed", file_id=str(file_id))
        raise
    try:
        stored = await repository.create_file(
            session,
            principal,
            file_id=file_id,
            original_name=name,
            kind=kind,
            size_bytes=len(data),
            sha256=hashlib.sha256(data).hexdigest(),
            storage_key=key,
            # Pictures have no text yet: they wait for the owner to ask for OCR.
            status="needs_ocr" if kind == "image" else "queued",
        )
    except Exception:
        await storage.delete(key)
        raise
    return FileOut.model_validate(stored)


async def list_files(session: AsyncSession, principal: Principal) -> list[FileOut]:
    return [FileOut.model_validate(f) for f in await repository.list_files(session, principal)]


async def get_file(session: AsyncSession, principal: Principal, file_id: uuid.UUID) -> FileOut:
    stored = await repository.get_file(session, principal, file_id)
    if stored is None:
        raise NotFoundError(_NOT_FOUND)
    return FileOut.model_validate(stored)


async def read_original(
    session: AsyncSession, principal: Principal, storage: StorageAdapter, file_id: uuid.UUID
) -> tuple[FileOut, bytes]:
    stored = await repository.get_file(session, principal, file_id)
    if stored is None:
        raise NotFoundError(_NOT_FOUND)
    try:
        data = await storage.get(stored.storage_key)
    except StorageError:
        raise NotFoundError("The original file is no longer available.") from None
    return FileOut.model_validate(stored), data


async def begin_ocr(session: AsyncSession, principal: Principal, file_id: uuid.UUID) -> FileOut:
    """Mark a file as queued for OCR. Only a file that is waiting for OCR qualifies.

    Does not commit: the API queues the job and commits both together.
    """
    stored = await repository.get_file(session, principal, file_id, lock=True)
    if stored is None:
        raise NotFoundError(_NOT_FOUND)
    if stored.status != "needs_ocr":
        raise ConflictError("This file is not waiting to be read with AI.")
    await repository.mark_queued(session, principal, file_id)
    refreshed = await repository.get_file(session, principal, file_id)
    assert refreshed is not None
    return FileOut.model_validate(refreshed)


async def delete_file(
    session: AsyncSession, principal: Principal, storage: StorageAdapter, file_id: uuid.UUID
) -> DeletedFile:
    """Delete the original. A document created from it is kept."""
    key = await repository.delete_file(session, principal, file_id)
    if key is None:
        raise NotFoundError(_NOT_FOUND)
    await session.commit()
    try:
        await storage.delete(key)
    except StorageError:
        logger.error("file_remove_failed", file_id=str(file_id))
    return DeletedFile(id=file_id)
