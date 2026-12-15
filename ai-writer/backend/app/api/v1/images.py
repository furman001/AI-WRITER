import uuid

from fastapi import APIRouter, Request, Response, status

from app.api.deps import PrincipalDep, SessionDep, SettingsDep
from app.api.v1.files import read_limited
from app.core.schemas import Envelope, ok
from app.infrastructure.storage import StorageAdapter
from app.modules.identity.repository import ensure_profile
from app.modules.images import service
from app.modules.images.schemas import ImageOut

router = APIRouter(prefix="/images", tags=["images"])


def _storage(request: Request) -> StorageAdapter:
    storage: StorageAdapter = request.app.state.storage
    return storage


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Upload a picture for a document (raw body: PNG, JPEG, WebP or GIF)",
)
async def upload_image(
    request: Request, principal: PrincipalDep, session: SessionDep, settings: SettingsDep
) -> Envelope[ImageOut]:
    data = await read_limited(request, settings.max_image_bytes, "image")
    await ensure_profile(session, principal)
    return ok(
        await service.register_image(
            session, principal, _storage(request), data=data, max_bytes=settings.max_image_bytes
        )
    )


@router.get("/{image_id}", summary="The picture itself (owner only)")
async def get_image(
    image_id: uuid.UUID, request: Request, principal: PrincipalDep, session: SessionDep
) -> Response:
    content_type, data = await service.read_image(session, principal, _storage(request), image_id)
    # The type comes from the stored, sniffed value, never from the user. `sandbox` stops a
    # browser from running anything even if the response were opened as a page.
    return Response(
        content=data,
        media_type=content_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, max-age=3600",
        },
    )
