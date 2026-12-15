import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status

from app.api.deps import PrincipalDep, SessionDep
from app.core.schemas import Envelope, ok
from app.modules.documents import service
from app.modules.documents.schemas import (
    DeletedDocument,
    DocumentCreate,
    DocumentDuplicate,
    DocumentMove,
    DocumentOut,
    DocumentSummary,
    DocumentUpdate,
    VersionCheckpoint,
    VersionCreate,
    VersionOut,
    VersionRestore,
    VersionSummary,
)
from app.modules.identity.repository import ensure_profile

router = APIRouter(prefix="/documents", tags=["documents"])

SortOrder = Literal["updated", "created", "title"]


@router.get("", summary="List my documents (or my trash with ?trashed=true)")
async def list_documents(
    principal: PrincipalDep,
    session: SessionDep,
    trashed: bool = False,
    q: Annotated[str | None, Query(max_length=100, description="Search title and text")] = None,
    sort: SortOrder = "updated",
    folder_id: uuid.UUID | None = None,
    unfiled: bool = False,
) -> Envelope[list[DocumentSummary]]:
    query = q.strip() if q else None
    return ok(
        await service.list_documents(
            session,
            principal,
            trashed=trashed,
            query=query or None,
            sort=sort,
            folder_id=folder_id,
            unfiled=unfiled,
        )
    )


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a document")
async def create_document(
    body: DocumentCreate, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentOut]:
    # Same transaction as the insert: the owner's profile row must exist (foreign key).
    await ensure_profile(session, principal)
    return ok(await service.create_document(session, principal, body))


@router.post(
    "/{document_id}/duplicate",
    status_code=status.HTTP_201_CREATED,
    summary="Copy a document",
)
async def duplicate_document(
    document_id: uuid.UUID,
    principal: PrincipalDep,
    session: SessionDep,
    body: DocumentDuplicate | None = None,
) -> Envelope[DocumentOut]:
    title = body.title if body else None
    return ok(await service.duplicate_document(session, principal, document_id, title))


@router.put("/{document_id}/folder", summary="Move a document into a folder (or out of it)")
async def move_document(
    document_id: uuid.UUID, body: DocumentMove, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentSummary]:
    return ok(await service.move_document(session, principal, document_id, body.folder_id))


@router.get("/{document_id}", summary="Open a document")
async def get_document(
    document_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentOut]:
    return ok(await service.get_document(session, principal, document_id))


@router.patch("/{document_id}", summary="Save changes (409 if the revision is out of date)")
async def update_document(
    document_id: uuid.UUID, body: DocumentUpdate, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentOut]:
    return ok(await service.update_document(session, principal, document_id, body))


@router.delete("/{document_id}", summary="Move a document to the trash")
async def trash_document(
    document_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentSummary]:
    return ok(await service.trash_document(session, principal, document_id))


@router.post("/{document_id}/restore", summary="Restore a document from the trash")
async def restore_document(
    document_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[DocumentSummary]:
    return ok(await service.restore_document(session, principal, document_id))


@router.delete("/{document_id}/permanent", summary="Delete a trashed document forever")
async def delete_forever(
    document_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[DeletedDocument]:
    return ok(await service.delete_forever(session, principal, document_id))


@router.get("/{document_id}/versions", summary="Version history (newest first, latest 50)")
async def list_versions(
    document_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[list[VersionSummary]]:
    return ok(await service.list_versions(session, principal, document_id))


@router.post(
    "/{document_id}/versions",
    status_code=status.HTTP_201_CREATED,
    summary="Save a version of the document's saved state",
)
async def create_version(
    document_id: uuid.UUID,
    principal: PrincipalDep,
    session: SessionDep,
    body: VersionCreate | None = None,
) -> Envelope[VersionCheckpoint]:
    reason = body.reason if body else "manual"
    return ok(await service.create_version(session, principal, document_id, reason))


@router.get("/{document_id}/versions/{version_id}", summary="Read one version (with its content)")
async def get_version(
    document_id: uuid.UUID, version_id: uuid.UUID, principal: PrincipalDep, session: SessionDep
) -> Envelope[VersionOut]:
    return ok(await service.get_version(session, principal, document_id, version_id))


@router.post(
    "/{document_id}/versions/{version_id}/restore",
    summary="Restore a version (the current content is saved as a version first)",
)
async def restore_version(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    body: VersionRestore,
    principal: PrincipalDep,
    session: SessionDep,
) -> Envelope[DocumentOut]:
    return ok(
        await service.restore_version(
            session, principal, document_id, version_id, body.base_revision
        )
    )
