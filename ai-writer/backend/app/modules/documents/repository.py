"""Data access for documents. Every statement is scoped by ``principal.user_id`` (the owner)."""

import uuid
from typing import Any

from sqlalchemy import Text, cast, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.documents.models import Document, DocumentVersion

LIST_LIMIT = 500

SORT_ORDERS = {
    "updated": (Document.updated_at.desc(), Document.id),
    "created": (Document.created_at.desc(), Document.id),
    "title": (func.lower(Document.title), Document.id),
}


def _like_pattern(query: str) -> str:
    """A contains-pattern where %, _ and \\ in the user's text are matched literally."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def list_documents(
    session: AsyncSession,
    principal: Principal,
    *,
    trashed: bool,
    query: str | None = None,
    sort: str = "updated",
    folder_id: uuid.UUID | None = None,
    unfiled: bool = False,
) -> list[Document]:
    condition = Document.deleted_at.is_not(None) if trashed else Document.deleted_at.is_(None)
    statement = select(Document).where(Document.owner_id == principal.user_id, condition)
    if folder_id is not None:
        statement = statement.where(Document.folder_id == folder_id)
    elif unfiled:
        statement = statement.where(Document.folder_id.is_(None))
    if query:
        pattern = _like_pattern(query)
        statement = statement.where(
            or_(
                Document.title.ilike(pattern, escape="\\"),
                Document.text_content.ilike(pattern, escape="\\"),
            )
        )
    result = await session.execute(statement.order_by(*SORT_ORDERS[sort]).limit(LIST_LIMIT))
    return list(result.scalars())


async def create_document(
    session: AsyncSession,
    principal: Principal,
    title: str,
    *,
    content: dict[str, Any] | None = None,
    text_content: str = "",
    folder_id: uuid.UUID | None = None,
) -> Document:
    document = Document(
        owner_id=principal.user_id, title=title, text_content=text_content, folder_id=folder_id
    )
    if content is not None:
        document.content = content
    session.add(document)
    await session.flush()
    await session.refresh(document)
    return document


async def get_document(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> Document | None:
    result = await session.execute(
        select(Document)
        .where(Document.id == document_id, Document.owner_id == principal.user_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def save_document(
    session: AsyncSession,
    principal: Principal,
    document_id: uuid.UUID,
    *,
    base_revision: int,
    changes: dict[str, Any],
) -> Document | None:
    """Atomic compare-and-swap: saves only if the revision is still ``base_revision``."""
    result = await session.execute(
        update(Document)
        .where(
            Document.id == document_id,
            Document.owner_id == principal.user_id,
            Document.revision == base_revision,
            Document.deleted_at.is_(None),
        )
        .values(**changes, revision=Document.revision + 1)
        .returning(Document)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    return result.scalar_one_or_none()


async def move_to_trash(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> Document | None:
    result = await session.execute(
        update(Document)
        .where(
            Document.id == document_id,
            Document.owner_id == principal.user_id,
            Document.deleted_at.is_(None),
        )
        .values(deleted_at=func.now())
        .returning(Document)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    return result.scalar_one_or_none()


async def restore_from_trash(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> Document | None:
    result = await session.execute(
        update(Document)
        .where(
            Document.id == document_id,
            Document.owner_id == principal.user_id,
            Document.deleted_at.is_not(None),
        )
        .values(deleted_at=None)
        .returning(Document)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    return result.scalar_one_or_none()


async def delete_trashed(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> bool:
    """Permanently delete a document, but only while it is in the trash."""
    result = await session.execute(
        delete(Document)
        .where(
            Document.id == document_id,
            Document.owner_id == principal.user_id,
            Document.deleted_at.is_not(None),
        )
        .returning(Document.id)
    )
    return result.scalar_one_or_none() is not None


async def set_folder(
    session: AsyncSession,
    principal: Principal,
    document_id: uuid.UUID,
    folder_id: uuid.UUID | None,
) -> Document | None:
    """Move a document. Not an edit: the revision and "last edited" time are left alone."""
    result = await session.execute(
        update(Document)
        .where(Document.id == document_id, Document.owner_id == principal.user_id)
        .values(folder_id=folder_id, updated_at=Document.updated_at)
        .returning(Document)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    return result.scalar_one_or_none()


# --- versions (Phase 6 Part B). Every statement filters by owner AND document.

MAX_VERSIONS_PER_DOCUMENT = 50


async def list_versions(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> list[dict[str, Any]]:
    """Newest first, without content (it can be large)."""
    result = await session.execute(
        select(
            DocumentVersion.id,
            DocumentVersion.document_id,
            DocumentVersion.reason,
            DocumentVersion.title,
            func.length(DocumentVersion.text_content).label("char_count"),
            DocumentVersion.created_at,
        )
        .where(
            DocumentVersion.owner_id == principal.user_id,
            DocumentVersion.document_id == document_id,
        )
        .order_by(DocumentVersion.created_at.desc(), DocumentVersion.id)
        .limit(MAX_VERSIONS_PER_DOCUMENT)
    )
    return [dict(row._mapping) for row in result]


async def latest_version(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> DocumentVersion | None:
    result = await session.execute(
        select(DocumentVersion)
        .where(
            DocumentVersion.owner_id == principal.user_id,
            DocumentVersion.document_id == document_id,
        )
        .order_by(DocumentVersion.created_at.desc(), DocumentVersion.id)
        .limit(1)
    )
    return result.scalar_one_or_none()


async def get_version(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID, version_id: uuid.UUID
) -> DocumentVersion | None:
    result = await session.execute(
        select(DocumentVersion).where(
            DocumentVersion.id == version_id,
            DocumentVersion.owner_id == principal.user_id,
            DocumentVersion.document_id == document_id,
        )
    )
    return result.scalar_one_or_none()


async def add_version(
    session: AsyncSession, principal: Principal, document: Document, reason: str
) -> DocumentVersion:
    version = DocumentVersion(
        owner_id=principal.user_id,
        document_id=document.id,
        reason=reason,
        title=document.title,
        content=document.content,
        text_content=document.text_content,
    )
    session.add(version)
    await session.flush()
    await session.refresh(version)
    return version


async def prune_versions(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> None:
    """Keep only the newest ``MAX_VERSIONS_PER_DOCUMENT`` versions of one document."""
    keep = (
        select(DocumentVersion.id)
        .where(
            DocumentVersion.owner_id == principal.user_id,
            DocumentVersion.document_id == document_id,
        )
        .order_by(DocumentVersion.created_at.desc(), DocumentVersion.id)
        .limit(MAX_VERSIONS_PER_DOCUMENT)
    )
    await session.execute(
        delete(DocumentVersion).where(
            DocumentVersion.owner_id == principal.user_id,
            DocumentVersion.document_id == document_id,
            DocumentVersion.id.not_in(keep),
        )
    )


# --- picture references (ADR 0033)


async def image_is_referenced(
    session: AsyncSession, principal: Principal, image_id: uuid.UUID
) -> bool:
    """True when the id appears in any of the owner's documents (trash included) or versions.

    It looks for the id anywhere in the stored JSON, so it errs on the side of keeping a picture.
    """
    needle = str(image_id)
    in_document = (
        select(Document.id)
        .where(
            Document.owner_id == principal.user_id,
            cast(Document.content, Text).contains(needle),
        )
        .limit(1)
    )
    in_version = (
        select(DocumentVersion.id)
        .where(
            DocumentVersion.owner_id == principal.user_id,
            cast(DocumentVersion.content, Text).contains(needle),
        )
        .limit(1)
    )
    for statement in (in_document, in_version):
        if (await session.execute(statement)).first() is not None:
            return True
    return False
