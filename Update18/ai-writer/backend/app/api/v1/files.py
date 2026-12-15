import uuid
from typing import Annotated
from urllib.parse import quote, unquote

from fastapi import APIRouter, Header, Request, Response, status

from app.api.deps import PrincipalDep, SessionDep, SettingsDep
from app.core.errors import (
    FileTooLargeError,
    InvalidFileError,
    RateLimitedError,
    ServiceUnavailableError,
)
from app.core.schemas import Envelope, ok
from app.infrastructure.rate_limit import RateLimiter
from app.infrastructure.storage import StorageAdapter
from app.infrastructure.storage.local import make_key
from app.modules.files import service
from app.modules.files.schemas import DeletedFile, FileOut
from app.modules.identity.repository import ensure_profile
from app.modules.jobs import service as jobs_service

router = APIRouter(prefix="/files", tags=["files"])


def _storage(request: Request) -> StorageAdapter:
    storage: StorageAdapter = request.app.state.storage
    return storage


async def read_limited(request: Request, limit: int, noun: str = "file") -> bytes:
    """Read the request body, refusing as soon as it is larger than ``limit``."""
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise FileTooLargeError(f"The {noun} is larger than {limit // (1024 * 1024)} MB.")
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise FileTooLargeError(f"The {noun} is larger than {limit // (1024 * 1024)} MB.")
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Upload a file (raw body; the percent-encoded name goes in the X-Filename header)",
)
async def upload_file(
    request: Request,
    principal: PrincipalDep,
    session: SessionDep,
    settings: SettingsDep,
    x_filename: Annotated[str, Header(min_length=1, max_length=3000)],
) -> Envelope[FileOut]:
    # In a header, not the URL: web servers log URLs, and file names are personal.
    filename = unquote(x_filename)
    data = await read_limited(request, settings.max_upload_bytes)
    if not data:
        raise InvalidFileError("The file is empty.")
    storage = _storage(request)
    await ensure_profile(session, principal)
    uploaded = await service.register_upload(
        session,
        principal,
        storage,
        filename=filename,
        data=data,
        max_bytes=settings.max_upload_bytes,
    )
    try:
        if uploaded.status == "queued":  # pictures wait for the owner to ask for OCR
            await jobs_service.enqueue_extraction(session, principal, uploaded.id)
        await session.commit()
    except Exception:
        await session.rollback()
        await storage.delete(make_key(principal.user_id, uploaded.id))
        raise
    return ok(uploaded)


@router.get("", summary="List my uploaded files")
async def list_files(principal: PrincipalDep, session: SessionDep) -> Envelope[list[FileOut]]:
    return ok(await service.list_files(session, principal))


@router.get("/{file_id}", summary="One file and its processing status")
async def get_file(
    file_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[FileOut]:
    return ok(await service.get_file(session, principal, file_id))


@router.post(
    "/{file_id}/ocr",
    summary="Read a scanned PDF or a picture with AI (sends the file to the AI provider)",
)
async def read_with_ai(
    file_id: uuid.UUID, request: Request, principal: PrincipalDep, session: SessionDep
) -> Envelope[FileOut]:
    if request.app.state.ai_provider is None:
        raise ServiceUnavailableError("AI is not configured on the server.")
    limiter: RateLimiter = request.app.state.ai_rate_limiter
    if not limiter.allow(principal.user_id):
        raise RateLimitedError()
    queued = await service.begin_ocr(session, principal, file_id)
    try:
        await jobs_service.enqueue_ocr(session, principal, file_id)
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    return ok(queued)


@router.get("/{file_id}/download", summary="Download the original file")
async def download_file(
    file_id: uuid.UUID, request: Request, principal: PrincipalDep, session: SessionDep
) -> Response:
    uploaded, data = await service.read_original(session, principal, _storage(request), file_id)
    # Always an attachment with a neutral type: an uploaded file is never rendered by the browser.
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(uploaded.original_name)}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{file_id}", summary="Delete the original file (a document made from it is kept)")
async def delete_file(
    file_id: uuid.UUID, request: Request, principal: PrincipalDep, session: SessionDep
) -> Envelope[DeletedFile]:
    return ok(await service.delete_file(session, principal, _storage(request), file_id))
