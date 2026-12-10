"""Baseline: establish migration history.

Phase 1 defines no tables. This revision exists so that ``alembic upgrade head`` works on a fresh
database, creates the ``alembic_version`` bookkeeping table, and gives Phase 2 (profiles,
settings, ownership) a revision to build on. All schema changes must be made through Alembic.

Revision ID: 0001
Revises:
Create Date: 2026-12-09
"""

from collections.abc import Sequence

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """No schema objects in Phase 1."""


def downgrade() -> None:
    """No schema objects in Phase 1."""
