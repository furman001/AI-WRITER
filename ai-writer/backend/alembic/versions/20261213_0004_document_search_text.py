"""Searchable plain text for documents (Phase 4).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-13
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _extract_text(content: dict[str, Any]) -> str:
    """A frozen copy of the extraction rules, so this migration never changes with the app."""
    parts: list[str] = []

    def walk(node: Any, depth: int) -> None:
        if depth > 64 or not isinstance(node, dict):
            return
        if node.get("type") == "text":
            if isinstance(node.get("text"), str):
                parts.append(node["text"])
            return
        children = node.get("content")
        if isinstance(children, list):
            for child in children:
                walk(child, depth + 1)
        if node.get("type") not in (None, "doc"):
            parts.append("\n")

    walk(content, 0)
    return "".join(parts).strip()


def upgrade() -> None:
    op.add_column(
        "documents", sa.Column("text_content", sa.Text(), server_default="", nullable=False)
    )
    connection = op.get_bind()
    rows = connection.execute(sa.text("SELECT id, content FROM documents")).all()
    for row in rows:
        connection.execute(
            sa.text("UPDATE documents SET text_content = :text WHERE id = :id"),
            {"text": _extract_text(row.content), "id": row.id},
        )


def downgrade() -> None:
    op.drop_column("documents", "text_content")
