from uuid import UUID

from pydantic import BaseModel, ConfigDict


class ImageOut(BaseModel):
    """What the browser may know about an image. Never the storage key."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    content_type: str
    size_bytes: int
