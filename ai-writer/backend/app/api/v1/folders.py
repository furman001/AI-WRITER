import uuid

from fastapi import APIRouter, status

from app.api.deps import PrincipalDep, SessionDep
from app.core.schemas import Envelope, ok
from app.modules.folders import service
from app.modules.folders.schemas import DeletedFolder, FolderOut, FolderWrite
from app.modules.identity.repository import ensure_profile

router = APIRouter(prefix="/folders", tags=["folders"])


@router.get("", summary="List my folders")
async def list_folders(principal: PrincipalDep, session: SessionDep) -> Envelope[list[FolderOut]]:
    return ok(await service.list_folders(session, principal))


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a folder")
async def create_folder(
    body: FolderWrite, principal: PrincipalDep, session: SessionDep
) -> Envelope[FolderOut]:
    # Same transaction as the insert: the owner's profile row must exist (foreign key).
    await ensure_profile(session, principal)
    return ok(await service.create_folder(session, principal, body))


@router.patch("/{folder_id}", summary="Rename a folder")
async def rename_folder(
    folder_id: uuid.UUID, body: FolderWrite, principal: PrincipalDep, session: SessionDep
) -> Envelope[FolderOut]:
    return ok(await service.rename_folder(session, principal, folder_id, body))


@router.delete("/{folder_id}", summary="Delete a folder (its documents stay, without a folder)")
async def delete_folder(
    folder_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[DeletedFolder]:
    return ok(await service.delete_folder(session, principal, folder_id))
