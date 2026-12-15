"""Images used inside documents (ADR 0030): metadata only, the bytes live in private storage.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "images",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("content_type", sa.String(length=20), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=100), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')",
            name="ck_images_content_type_valid",
        ),
        sa.CheckConstraint("size_bytes > 0", name="ck_images_size_positive"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["profiles.id"], name="fk_images_owner_id_profiles", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_images"),
        sa.UniqueConstraint("id", "owner_id", name="uq_images_id_owner_id"),
    )
    op.create_index("ix_images_owner_id_created_at", "images", ["owner_id", "created_at"])
    op.execute("ALTER TABLE images ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_images_owner_id_created_at", table_name="images")
    op.drop_table("images")
