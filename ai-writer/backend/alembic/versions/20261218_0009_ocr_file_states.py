"""Allow picture files and the 'needs_ocr' state (ADR 0031).

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-18
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_files_kind_valid", "files", type_="check")
    op.drop_constraint("ck_files_status_valid", "files", type_="check")
    op.create_check_constraint(
        "ck_files_kind_valid", "files", "kind IN ('text', 'markdown', 'docx', 'pdf', 'image')"
    )
    op.create_check_constraint(
        "ck_files_status_valid",
        "files",
        "status IN ('queued', 'processing', 'processed', 'failed', 'needs_ocr')",
    )


def downgrade() -> None:
    # Rows that use the new values cannot satisfy the old rules: remove them first.
    op.execute("DELETE FROM files WHERE kind = 'image'")
    op.execute("UPDATE files SET status = 'failed' WHERE status = 'needs_ocr'")
    op.drop_constraint("ck_files_kind_valid", "files", type_="check")
    op.drop_constraint("ck_files_status_valid", "files", type_="check")
    op.create_check_constraint(
        "ck_files_kind_valid", "files", "kind IN ('text', 'markdown', 'docx', 'pdf')"
    )
    op.create_check_constraint(
        "ck_files_status_valid",
        "files",
        "status IN ('queued', 'processing', 'processed', 'failed')",
    )
