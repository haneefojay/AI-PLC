"""ladder programs: the model and source map beside the compiled ST (ladder.v1, runs.v1)

Every existing version is an ST program. The columns are added with their defaults, so no row is
updated and the trigger that keeps program versions immutable stays in place.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-22 18:00:00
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
    op.add_column(
        "program_versions",
        sa.Column("source_kind", sa.String(16), server_default="st", nullable=False),
    )
    op.add_column("program_versions", sa.Column("ladder_model", postgresql.JSONB(), nullable=True))
    op.add_column(
        "program_versions", sa.Column("ladder_source_map", postgresql.JSONB(), nullable=True)
    )
    op.create_check_constraint(
        op.f("ck_program_versions_source_kind"),
        "program_versions",
        "source_kind IN ('st', 'ladder')",
    )
    op.create_check_constraint(
        op.f("ck_program_versions_ladder_model"),
        "program_versions",
        "(source_kind = 'ladder') = (ladder_model IS NOT NULL)"
        " AND (source_kind = 'ladder') = (ladder_source_map IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_program_versions_ladder_model"), "program_versions")
    op.drop_constraint(op.f("ck_program_versions_source_kind"), "program_versions")
    op.drop_column("program_versions", "ladder_source_map")
    op.drop_column("program_versions", "ladder_model")
    op.drop_column("program_versions", "source_kind")
