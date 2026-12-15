"""Folders (Phase 4): flat folders and documents.folder_id.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "folders",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["profiles.id"], name="fk_folders_owner_id_profiles", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_folders"),
        sa.UniqueConstraint("id", "owner_id", name="uq_folders_id_owner_id"),
        sa.UniqueConstraint("owner_id", "name", name="uq_folders_owner_id_name"),
    )
    op.execute("ALTER TABLE folders ENABLE ROW LEVEL SECURITY")

    op.add_column("documents", sa.Column("folder_id", sa.Uuid(), nullable=True))
    op.create_index("ix_documents_owner_id_folder_id", "documents", ["owner_id", "folder_id"])
    # PostgreSQL 15+: clear only folder_id when the folder is deleted (owner_id is NOT NULL).
    op.execute(
        "ALTER TABLE documents ADD CONSTRAINT fk_documents_folder_id_folders "
        "FOREIGN KEY (folder_id, owner_id) REFERENCES folders (id, owner_id) "
        "ON DELETE SET NULL (folder_id)"
    )


def downgrade() -> None:
    op.drop_constraint("fk_documents_folder_id_folders", "documents", type_="foreignkey")
    op.drop_index("ix_documents_owner_id_folder_id", table_name="documents")
    op.drop_column("documents", "folder_id")
    op.drop_table("folders")
