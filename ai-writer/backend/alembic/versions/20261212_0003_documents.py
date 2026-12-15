"""Documents (Phase 3): a user's documents with revisions and a trash.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

EMPTY_DOCUMENT_SQL = """'{"type": "doc", "content": [{"type": "paragraph"}]}'::jsonb"""


def upgrade() -> None:
    op.create_table(
        "documents",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=255), server_default="", nullable=False),
        sa.Column(
            "content",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text(EMPTY_DOCUMENT_SQL),
            nullable=False,
        ),
        sa.Column("revision", sa.Integer(), server_default="1", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("revision >= 1", name="ck_documents_revision_positive"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["profiles.id"], name="fk_documents_owner_id_profiles", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_documents"),
        sa.UniqueConstraint("id", "owner_id", name="uq_documents_id_owner_id"),
    )
    op.create_index(
        "ix_documents_owner_id_deleted_at_updated_at",
        "documents",
        ["owner_id", "deleted_at", "updated_at"],
    )
    # Deny-all for Supabase's Data API (not the backend's protection, see docs/security.md).
    op.execute("ALTER TABLE documents ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_documents_owner_id_deleted_at_updated_at", table_name="documents")
    op.drop_table("documents")
