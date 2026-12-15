"""Use cases for documents. The caller is always a verified ``Principal``."""

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, RevisionConflictError
from app.core.principal import Principal
from app.modules.documents import repository
from app.modules.documents.models import Document, DocumentVersion
from app.modules.documents.schemas import (
    MAX_CONTENT_BYTES,
    MAX_TITLE_LENGTH,
    DeletedDocument,
    DocumentCreate,
    DocumentOut,
    DocumentSummary,
    DocumentUpdate,
    VersionCheckpoint,
    VersionOut,
    VersionSummary,
)
from app.modules.documents.text import extract_text

_NOT_FOUND = "Document not found."
_FOLDER_NOT_FOUND = "Folder not found."


async def list_documents(
    session: AsyncSession,
    principal: Principal,
    *,
    trashed: bool,
    query: str | None = None,
    sort: str = "updated",
    folder_id: uuid.UUID | None = None,
    unfiled: bool = False,
) -> list[DocumentSummary]:
    documents = await repository.list_documents(
        session,
        principal,
        trashed=trashed,
        query=query,
        sort=sort,
        folder_id=folder_id,
        unfiled=unfiled,
    )
    return [DocumentSummary.model_validate(document) for document in documents]


async def create_document(
    session: AsyncSession, principal: Principal, payload: DocumentCreate
) -> DocumentOut:
    try:
        document = await repository.create_document(
            session, principal, payload.title, folder_id=payload.folder_id
        )
    except IntegrityError:
        await session.rollback()
        raise NotFoundError(_FOLDER_NOT_FOUND) from None
    await session.commit()
    return DocumentOut.model_validate(document)


async def _require(session: AsyncSession, principal: Principal, document_id: uuid.UUID) -> Document:
    document = await repository.get_document(session, principal, document_id)
    if document is None:
        # Another user's document and a missing one are indistinguishable (always 404).
        raise NotFoundError(_NOT_FOUND)
    return document


async def get_document(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> DocumentOut:
    return DocumentOut.model_validate(await _require(session, principal, document_id))


async def update_document(
    session: AsyncSession,
    principal: Principal,
    document_id: uuid.UUID,
    payload: DocumentUpdate,
) -> DocumentOut:
    changes: dict[str, object] = {}
    if payload.title is not None:
        changes["title"] = payload.title
    if payload.content is not None:
        changes["content"] = payload.content
        changes["text_content"] = extract_text(payload.content)

    saved = await repository.save_document(
        session, principal, document_id, base_revision=payload.base_revision, changes=changes
    )
    if saved is not None:
        await session.commit()
        return DocumentOut.model_validate(saved)

    await session.rollback()
    current = await _require(session, principal, document_id)
    if current.deleted_at is not None:
        raise ConflictError("The document is in the trash. Restore it to edit it.")
    raise RevisionConflictError(details=[{"current_revision": current.revision}])


async def trash_document(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> DocumentSummary:
    trashed = await repository.move_to_trash(session, principal, document_id)
    if trashed is None:
        # Already in the trash (idempotent) or not the caller's document.
        trashed = await _require(session, principal, document_id)
    await session.commit()
    return DocumentSummary.model_validate(trashed)


async def restore_document(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> DocumentSummary:
    restored = await repository.restore_from_trash(session, principal, document_id)
    if restored is None:
        restored = await _require(session, principal, document_id)  # already active (idempotent)
    await session.commit()
    return DocumentSummary.model_validate(restored)


async def delete_forever(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> DeletedDocument:
    if not await repository.delete_trashed(session, principal, document_id):
        await _require(session, principal, document_id)
        raise ConflictError("Only documents in the trash can be deleted permanently.")
    await session.commit()
    return DeletedDocument(id=document_id)


async def duplicate_document(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID, title: str | None
) -> DocumentOut:
    """A new document (revision 1) with the same content. Works on trashed documents too."""
    source = await _require(session, principal, document_id)
    copy_title = (title if title is not None else f"{source.title} (copy)")[:MAX_TITLE_LENGTH]
    copy = await repository.create_document(
        session,
        principal,
        copy_title.strip(),
        content=source.content,
        text_content=source.text_content,
        folder_id=source.folder_id,
    )
    await session.commit()
    return DocumentOut.model_validate(copy)


async def move_document(
    session: AsyncSession,
    principal: Principal,
    document_id: uuid.UUID,
    folder_id: uuid.UUID | None,
) -> DocumentSummary:
    try:
        moved = await repository.set_folder(session, principal, document_id, folder_id)
    except IntegrityError:
        # The composite foreign key rejects a folder that is missing or belongs to someone else.
        await session.rollback()
        await _require(session, principal, document_id)
        raise NotFoundError(_FOLDER_NOT_FOUND) from None
    if moved is None:
        raise NotFoundError(_NOT_FOUND)
    await session.commit()
    return DocumentSummary.model_validate(moved)


# --- versions (Phase 6 Part B, ADR 0026)

AUTO_CHECKPOINT_INTERVAL = timedelta(minutes=5)
_VERSION_NOT_FOUND = "Version not found."


def _summary(version: DocumentVersion) -> VersionSummary:
    return VersionSummary(
        id=version.id,
        document_id=version.document_id,
        reason=version.reason,
        title=version.title,
        char_count=len(version.text_content),
        created_at=version.created_at,
    )


async def list_versions(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID
) -> list[VersionSummary]:
    await _require(session, principal, document_id)
    rows = await repository.list_versions(session, principal, document_id)
    return [VersionSummary.model_validate(row) for row in rows]


async def get_version(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID, version_id: uuid.UUID
) -> VersionOut:
    await _require(session, principal, document_id)
    version = await repository.get_version(session, principal, document_id, version_id)
    if version is None:
        raise NotFoundError(_VERSION_NOT_FOUND)
    return VersionOut(**_summary(version).model_dump(), content=version.content)


async def create_version(
    session: AsyncSession, principal: Principal, document_id: uuid.UUID, reason: str
) -> VersionCheckpoint:
    """Save the document's *saved* state as a version, unless that adds nothing."""
    document = await _require(session, principal, document_id)
    if document.deleted_at is not None:
        raise ConflictError("The document is in the trash. Restore it first.")
    latest = await repository.latest_version(session, principal, document_id)
    if latest is None:
        if reason == "auto" and not document.text_content.strip():
            return VersionCheckpoint(created=False, version=None)  # nothing written yet
    else:
        if latest.content == document.content:
            return VersionCheckpoint(created=False, version=_summary(latest))
        too_soon = datetime.now(UTC) - latest.created_at < AUTO_CHECKPOINT_INTERVAL
        if reason == "auto" and too_soon:
            return VersionCheckpoint(created=False, version=_summary(latest))
    version = await repository.add_version(session, principal, document, reason)
    await repository.prune_versions(session, principal, document_id)
    await session.commit()
    return VersionCheckpoint(created=True, version=_summary(version))


async def restore_version(
    session: AsyncSession,
    principal: Principal,
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    base_revision: int,
) -> DocumentOut:
    """Replace the content with an older version. The current content is saved first."""
    document = await _require(session, principal, document_id)
    if document.deleted_at is not None:
        raise ConflictError("The document is in the trash. Restore it to edit it.")
    version = await repository.get_version(session, principal, document_id, version_id)
    if version is None:
        raise NotFoundError(_VERSION_NOT_FOUND)
    if document.revision != base_revision:
        raise RevisionConflictError(details=[{"current_revision": document.revision}])

    latest = await repository.latest_version(session, principal, document_id)
    if latest is None or latest.content != document.content:
        await repository.add_version(session, principal, document, "before_restore")
    saved = await repository.save_document(
        session,
        principal,
        document_id,
        base_revision=base_revision,
        changes={"content": version.content, "text_content": version.text_content},
    )
    if saved is None:
        await session.rollback()
        current = await _require(session, principal, document_id)
        raise RevisionConflictError(details=[{"current_revision": current.revision}])
    await repository.prune_versions(session, principal, document_id)
    await session.commit()
    return DocumentOut.model_validate(saved)


async def import_document(
    session: AsyncSession, principal: Principal, title: str, content: dict[str, Any]
) -> DocumentOut:
    """A new document with content made elsewhere (an uploaded file). Does not commit."""
    if (
        len(json.dumps(content, separators=(",", ":"), ensure_ascii=False).encode())
        > MAX_CONTENT_BYTES
    ):
        raise ValueError("content is too large")
    document = await repository.create_document(
        session,
        principal,
        title.strip()[:MAX_TITLE_LENGTH],
        content=content,
        text_content=extract_text(content),
    )
    return DocumentOut.model_validate(document)
