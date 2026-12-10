"""Profiles and user settings (Phase 2).

``profiles.id`` is the Supabase Auth user id. ``user_settings`` is 1:1 with a profile.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "profiles",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("display_name", sa.String(length=120), nullable=True),
        sa.Column(
            "last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name="pk_profiles"),
        sa.UniqueConstraint("email", name="uq_profiles_email"),
    )
    op.create_table(
        "user_settings",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("ui_language", sa.String(length=8), server_default="en", nullable=False),
        sa.Column("theme", sa.String(length=16), server_default="system", nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("ui_language IN ('en', 'ur')", name="ck_user_settings_ui_language_supported"),
        sa.CheckConstraint(
            "theme IN ('light', 'dark', 'system')", name="ck_user_settings_theme_supported"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["profiles.id"],
            name="fk_user_settings_user_id_profiles",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name="pk_user_settings"),
    )
    # Supabase exposes every table in the public schema through its Data API. Enabling RLS with
    # no policies denies all access through that API. This is NOT the backend's protection: the
    # backend's database role bypasses RLS (see docs/security.md). Skipped nowhere: it is
    # harmless on plain PostgreSQL.
    op.execute("ALTER TABLE profiles ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("user_settings")
    op.drop_table("profiles")
