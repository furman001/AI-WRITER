from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

FileStatus = Literal["queued", "processing", "processed", "failed", "needs_ocr"]
FileKind = Literal["text", "markdown", "docx", "pdf", "image"]


class FileOut(BaseModel):
    """What the browser may know about a file. Never the storage key."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    original_name: str
    kind: FileKind
    size_bytes: int
    status: FileStatus
    error_code: str | None
    page_count: int | None
    document_id: UUID | None
    created_at: datetime
    processed_at: datetime | None


class DeletedFile(BaseModel):
    id: UUID
