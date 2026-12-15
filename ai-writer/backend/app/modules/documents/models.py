"""The ``documents`` table.

``content`` holds the editor's ProseMirror/Tiptap JSON (the canonical format, ADR 0011).
``revision`` increases by one on every successful save and is used for conflict detection
(decision D11). ``deleted_at`` marks a document in the trash.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.db import Base, TimestampMixin, UUIDPrimaryKeyMixin

EMPTY_DOCUMENT: dict[str, Any] = {"type": "doc", "content": [{"type": "paragraph"}]}


def empty_document() -> dict[str, Any]:
    return {"type": "doc", "content": [{"type": "paragraph"}]}


class Document(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="revision_positive"),
        # Lets later child tables reference (id, owner_id) so cross-owner links are impossible.
        UniqueConstraint("id", "owner_id", name="uq_documents_id_owner_id"),
        Index(
            "ix_documents_owner_id_deleted_at_updated_at", "owner_id", "deleted_at", "updated_at"
        ),
        Index("ix_documents_owner_id_folder_id", "owner_id", "folder_id"),
        # Composite key: the folder must belong to the same owner. Deleting a folder clears
        # only folder_id (the migration writes ``SET NULL (folder_id)``), so documents stay.
        ForeignKeyConstraint(
            ["folder_id", "owner_id"],
            ["folders.id", "folders.owner_id"],
            name="fk_documents_folder_id_folders",
            ondelete="SET NULL (folder_id)",
        ),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    folder_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False, server_default="")
    content: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=empty_document,
        server_default=text("""'{"type": "doc", "content": [{"type": "paragraph"}]}'::jsonb"""),
    )
    # Plain text of ``content``, kept in step on every save; only used for search.
    text_content: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    revision: Mapped[int] = mapped_column(nullable=False, default=1, server_default="1")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


VERSION_REASONS = ("auto", "manual", "ai_accepted", "before_restore")


class DocumentVersion(UUIDPrimaryKeyMixin, Base):
    """A saved copy of a document's title and content (Phase 6 Part B, ADR 0026).

    Created by the server from the document's *saved* state, never from client-sent content.
    Deleting the document deletes its versions (composite key, same owner only).
    """

    __tablename__ = "document_versions"
    __table_args__ = (
        CheckConstraint(
            "reason IN ('auto', 'manual', 'ai_accepted', 'before_restore')", name="reason_valid"
        ),
        ForeignKeyConstraint(
            ["document_id", "owner_id"],
            ["documents.id", "documents.owner_id"],
            name="fk_document_versions_document_id_documents",
            ondelete="CASCADE",
        ),
        Index(
            "ix_document_versions_owner_id_document_id_created_at",
            "owner_id",
            "document_id",
            "created_at",
        ),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False, server_default="")
    content: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    text_content: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
