"""The ``folders`` table: a flat (one level) list of named folders per user."""

import uuid

from sqlalchemy import ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.db import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Folder(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "folders"
    __table_args__ = (
        # Lets documents reference (id, owner_id), so a document can never sit in another
        # user's folder.
        UniqueConstraint("id", "owner_id", name="uq_folders_id_owner_id"),
        # Exact duplicates are blocked here; the service also compares ignoring case.
        UniqueConstraint("owner_id", "name", name="uq_folders_owner_id_name"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
