import json
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_CONTENT_BYTES = 1_000_000
MAX_TITLE_LENGTH = 255


class DocumentSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    folder_id: UUID | None
    revision: int
    updated_at: datetime
    deleted_at: datetime | None


class DocumentOut(DocumentSummary):
    content: dict[str, Any]
    created_at: datetime


class DocumentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="", max_length=MAX_TITLE_LENGTH)
    folder_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()


class DocumentMove(BaseModel):
    """Put a document into a folder, or take it out of its folder (``folder_id: null``)."""

    model_config = ConfigDict(extra="forbid")

    folder_id: UUID | None


class DocumentDuplicate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Default: "<original title> (copy)". The client can send a translated title instead.
    title: str | None = Field(default=None, max_length=MAX_TITLE_LENGTH)

    @field_validator("title")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class DocumentUpdate(BaseModel):
    """Partial update. ``base_revision`` is the revision the client last saw (conflict check)."""

    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
    title: str | None = Field(default=None, max_length=MAX_TITLE_LENGTH)
    content: dict[str, Any] | None = None

    @field_validator("title")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None

    @field_validator("content")
    @classmethod
    def _valid_content(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        if value.get("type") != "doc":
            raise ValueError("content must be an editor document (type 'doc')")
        if len(json.dumps(value, separators=(",", ":")).encode()) > MAX_CONTENT_BYTES:
            raise ValueError("content is too large")
        return value

    @model_validator(mode="after")
    def _something_to_change(self) -> "DocumentUpdate":
        if self.title is None and self.content is None:
            raise ValueError("send a title, content or both")
        return self


class DeletedDocument(BaseModel):
    id: UUID


VersionReason = Literal["auto", "manual", "ai_accepted", "before_restore"]


class VersionSummary(BaseModel):
    """A version without its content (the list view)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    document_id: UUID
    reason: VersionReason
    title: str
    char_count: int
    created_at: datetime


class VersionOut(VersionSummary):
    content: dict[str, Any]


class VersionCreate(BaseModel):
    """``before_restore`` is only ever created by the server."""

    model_config = ConfigDict(extra="forbid")

    reason: Literal["auto", "manual", "ai_accepted"] = "manual"


class VersionCheckpoint(BaseModel):
    """``created`` is false when nothing new was worth saving (same content, or too soon)."""

    created: bool
    version: VersionSummary | None


class VersionRestore(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
