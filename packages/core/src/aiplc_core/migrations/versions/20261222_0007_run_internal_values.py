"""a ladder's internal values per run scenario, for display only (internal-values.v1, ADR-0019)

A new table beside ``run_traces``. Traces, their hashes and the rules that guard a run's outcome
do not change.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-22 20:00:00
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
        "run_internal_values",
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("scenario_id", sa.String(length=64), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("compressed_bytes", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "size_bytes > 0 AND compressed_bytes > 0", name=op.f("ck_run_internal_values_sizes")
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_run_internal_values_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["run_id", "scenario_id"],
            ["run_scenarios.run_id", "run_scenarios.scenario_id"],
            name="fk_run_internal_values_run_scenario",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["runs.id"],
            name=op.f("fk_run_internal_values_run_id_runs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("run_id", "scenario_id", name=op.f("pk_run_internal_values")),
    )
    op.execute(
        "CREATE TRIGGER run_internal_values_immutable BEFORE UPDATE ON run_internal_values "
        "FOR EACH ROW EXECUTE FUNCTION aiplc_reject_update()"
    )


def downgrade() -> None:
    op.drop_table("run_internal_values")
