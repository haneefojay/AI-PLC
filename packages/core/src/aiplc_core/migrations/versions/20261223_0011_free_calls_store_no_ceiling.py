"""forget a global AI ceiling of zero that a free scripted call stored

Free calls no longer store the ceiling. A row of zero left by an earlier one would keep refusing
every paid call whatever the settings say. Without it the settings decide, and theirs is zero too
unless someone chose a limit. A pause and any other limit are kept.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-23 15:25:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("DELETE FROM usage_budget WHERE limit_usd_micros = 0 AND NOT paused")


def downgrade() -> None:
    """Nothing to restore: the settings store the row again when it is needed."""
