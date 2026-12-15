"""Data access for folders. Every statement is scoped by ``principal.user_id`` (the owner)."""

import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.folders.models import Folder

LIST_LIMIT = 500


async def list_folders(session: AsyncSession, principal: Principal) -> list[Folder]:
    result = await session.execute(
        select(Folder)
        .where(Folder.owner_id == principal.user_id)
        .order_by(func.lower(Folder.name), Folder.id)
        .limit(LIST_LIMIT)
    )
    return list(result.scalars())


async def name_in_use(
    session: AsyncSession,
    principal: Principal,
    name: str,
    *,
    except_id: uuid.UUID | None = None,
) -> bool:
    statement = select(Folder.id).where(
        Folder.owner_id == principal.user_id, func.lower(Folder.name) == name.lower()
    )
    if except_id is not None:
        statement = statement.where(Folder.id != except_id)
    return (await session.execute(statement.limit(1))).first() is not None


async def create_folder(session: AsyncSession, principal: Principal, name: str) -> Folder:
    folder = Folder(owner_id=principal.user_id, name=name)
    session.add(folder)
    await session.flush()
    await session.refresh(folder)
    return folder


async def rename_folder(
    session: AsyncSession, principal: Principal, folder_id: uuid.UUID, name: str
) -> Folder | None:
    result = await session.execute(
        update(Folder)
        .where(Folder.id == folder_id, Folder.owner_id == principal.user_id)
        .values(name=name)
        .returning(Folder)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    return result.scalar_one_or_none()


async def delete_folder(session: AsyncSession, principal: Principal, folder_id: uuid.UUID) -> bool:
    result = await session.execute(
        delete(Folder)
        .where(Folder.id == folder_id, Folder.owner_id == principal.user_id)
        .returning(Folder.id)
    )
    return result.scalar_one_or_none() is not None
