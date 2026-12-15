"""Use cases for folders. The caller is always a verified ``Principal``."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.principal import Principal
from app.modules.folders import repository
from app.modules.folders.schemas import DeletedFolder, FolderOut, FolderWrite

_NOT_FOUND = "Folder not found."
_NAME_TAKEN = "You already have a folder with that name."


async def list_folders(session: AsyncSession, principal: Principal) -> list[FolderOut]:
    return [FolderOut.model_validate(f) for f in await repository.list_folders(session, principal)]


async def create_folder(
    session: AsyncSession, principal: Principal, payload: FolderWrite
) -> FolderOut:
    if await repository.name_in_use(session, principal, payload.name):
        raise ConflictError(_NAME_TAKEN)
    folder = await repository.create_folder(session, principal, payload.name)
    await session.commit()
    return FolderOut.model_validate(folder)


async def rename_folder(
    session: AsyncSession, principal: Principal, folder_id: uuid.UUID, payload: FolderWrite
) -> FolderOut:
    if await repository.name_in_use(session, principal, payload.name, except_id=folder_id):
        raise ConflictError(_NAME_TAKEN)
    folder = await repository.rename_folder(session, principal, folder_id, payload.name)
    if folder is None:
        raise NotFoundError(_NOT_FOUND)
    await session.commit()
    return FolderOut.model_validate(folder)


async def delete_folder(
    session: AsyncSession, principal: Principal, folder_id: uuid.UUID
) -> DeletedFolder:
    """Deletes the folder only. The database moves its documents out of it (SET NULL)."""
    if not await repository.delete_folder(session, principal, folder_id):
        raise NotFoundError(_NOT_FOUND)
    await session.commit()
    return DeletedFolder(id=folder_id)
