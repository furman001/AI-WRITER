"""Document versions (Phase 6 Part B): saved copies of a document for history and restore.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "document_versions",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("document_id", sa.Uuid(), nullable=False),
        sa.Column("reason", sa.String(length=20), nullable=False),
        sa.Column("title", sa.String(length=255), server_default="", nullable=False),
        sa.Column("content", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("text_content", sa.Text(), server_default="", nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "reason IN ('auto', 'manual', 'ai_accepted', 'before_restore')",
            name="ck_document_versions_reason_valid",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["profiles.id"],
            name="fk_document_versions_owner_id_profiles",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["document_id", "owner_id"],
            ["documents.id", "documents.owner_id"],
            name="fk_document_versions_document_id_documents",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_document_versions"),
    )
    op.create_index(
        "ix_document_versions_owner_id_document_id_created_at",
        "document_versions",
        ["owner_id", "document_id", "created_at"],
    )
    # Deny-all for Supabase's Data API (not the backend's protection, see docs/security.md).
    op.execute("ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_document_versions_owner_id_document_id_created_at", table_name="document_versions")
    op.drop_table("document_versions")
