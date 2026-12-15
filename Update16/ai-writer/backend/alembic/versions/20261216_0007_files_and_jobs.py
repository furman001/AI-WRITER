"""Files and jobs (Phase 7): uploaded originals' metadata and a PostgreSQL-backed job queue.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "files",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=100), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="queued", nullable=False),
        sa.Column("error_code", sa.String(length=50), nullable=True),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("document_id", sa.Uuid(), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "kind IN ('text', 'markdown', 'docx', 'pdf')", name="ck_files_kind_valid"
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'processing', 'processed', 'failed')",
            name="ck_files_status_valid",
        ),
        sa.CheckConstraint("size_bytes >= 0", name="ck_files_size_not_negative"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["profiles.id"], name="fk_files_owner_id_profiles", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_files"),
        sa.UniqueConstraint("id", "owner_id", name="uq_files_id_owner_id"),
    )
    op.create_index("ix_files_owner_id_created_at", "files", ["owner_id", "created_at"])
    # Deleting the document clears only document_id (PostgreSQL 15+); the file stays.
    op.execute(
        "ALTER TABLE files ADD CONSTRAINT fk_files_document_id_documents "
        "FOREIGN KEY (document_id, owner_id) REFERENCES documents (id, owner_id) "
        "ON DELETE SET NULL (document_id)"
    )
    op.execute("ALTER TABLE files ENABLE ROW LEVEL SECURITY")

    op.create_table(
        "jobs",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("file_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="queued", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("max_attempts", sa.Integer(), server_default="3", nullable=False),
        sa.Column(
            "run_after", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.String(length=50), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed')", name="ck_jobs_status_valid"
        ),
        sa.CheckConstraint(
            "attempts >= 0 AND max_attempts >= 1", name="ck_jobs_attempts_valid"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["profiles.id"], name="fk_jobs_owner_id_profiles", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["file_id", "owner_id"],
            ["files.id", "files.owner_id"],
            name="fk_jobs_file_id_files",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_jobs"),
    )
    op.create_index("ix_jobs_status_run_after", "jobs", ["status", "run_after"])
    op.create_index("ix_jobs_owner_id_file_id", "jobs", ["owner_id", "file_id"])
    op.execute("ALTER TABLE jobs ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_jobs_owner_id_file_id", table_name="jobs")
    op.drop_index("ix_jobs_status_run_after", table_name="jobs")
    op.drop_table("jobs")
    op.drop_constraint("fk_files_document_id_documents", "files", type_="foreignkey")
    op.drop_index("ix_files_owner_id_created_at", table_name="files")
    op.drop_table("files")
