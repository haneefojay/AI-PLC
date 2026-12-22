"""the reference plant chosen for a specification (io-spec.v1, F5)

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-22 15:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("spec_conversations", sa.Column("plant_id", sa.String(64), nullable=True))
    op.add_column("io_specs", sa.Column("plant_id", sa.String(64), nullable=True))


def downgrade() -> None:
    op.drop_column("io_specs", "plant_id")
    op.drop_column("spec_conversations", "plant_id")
