"""a session records when it last proved the second factor, and how (auth.md section 7.4)

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-23 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("sessions", sa.Column("mfa_verified_at", sa.DateTime(timezone=True)))
    op.add_column("sessions", sa.Column("mfa_method", sa.String(16)))
    op.create_check_constraint(
        "mfa_method",
        "sessions",
        "(mfa_verified_at IS NULL) = (mfa_method IS NULL)"
        " AND (mfa_method IS NULL OR mfa_method IN ('totp', 'recovery_code'))",
    )


def downgrade() -> None:
    op.drop_constraint("mfa_method", "sessions", type_="check")
    op.drop_column("sessions", "mfa_method")
    op.drop_column("sessions", "mfa_verified_at")
