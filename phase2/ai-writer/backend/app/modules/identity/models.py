"""Tables for the signed-in user. ``profiles.id`` equals the Supabase Auth user id.

There is deliberately no foreign key into Supabase's ``auth`` schema (ADR 0006): the application
database stays independent of the identity provider and works on plain local PostgreSQL.
"""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.infrastructure.db import Base, TimestampMixin

UI_LANGUAGES = ("en", "ur")
THEMES = ("light", "dark", "system")


class Profile(TimestampMixin, Base):
    __tablename__ = "profiles"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)  # = auth user id (no default)
    email: Mapped[str] = mapped_column(String(320), nullable=False, unique=True)
    display_name: Mapped[str | None] = mapped_column(String(120))
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class UserSettings(TimestampMixin, Base):
    __tablename__ = "user_settings"
    __table_args__ = (
        CheckConstraint("ui_language IN ('en', 'ur')", name="ui_language_supported"),
        CheckConstraint("theme IN ('light', 'dark', 'system')", name="theme_supported"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True
    )
    ui_language: Mapped[str] = mapped_column(String(8), nullable=False, server_default="en")
    theme: Mapped[str] = mapped_column(String(16), nullable=False, server_default="system")
