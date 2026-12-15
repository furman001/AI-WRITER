"""The ``files`` table: metadata of uploaded originals (the bytes live in private storage)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.db import Base, TimestampMixin, UUIDPrimaryKeyMixin

FILE_KINDS = ("text", "markdown", "docx", "pdf", "image")
FILE_STATUSES = ("queued", "processing", "processed", "failed", "needs_ocr")


class StoredFile(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "files"
    __table_args__ = (
        CheckConstraint("kind IN ('text', 'markdown', 'docx', 'pdf', 'image')", name="kind_valid"),
        CheckConstraint(
            "status IN ('queued', 'processing', 'processed', 'failed', 'needs_ocr')",
            name="status_valid",
        ),
        CheckConstraint("size_bytes >= 0", name="size_not_negative"),
        UniqueConstraint("id", "owner_id", name="uq_files_id_owner_id"),
        Index("ix_files_owner_id_created_at", "owner_id", "created_at"),
        # The created document must belong to the same owner. Deleting the document keeps the
        # file (only document_id is cleared).
        ForeignKeyConstraint(
            ["document_id", "owner_id"],
            ["documents.id", "documents.owner_id"],
            name="fk_files_document_id_documents",
            ondelete="SET NULL (document_id)",
        ),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    # Display only. Never used to build a path: the storage key is made from the ids.
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="queued")
    error_code: Mapped[str | None] = mapped_column(String(50))
    page_count: Mapped[int | None] = mapped_column()
    document_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
