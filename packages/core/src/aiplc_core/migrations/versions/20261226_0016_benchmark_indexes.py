"""Index benchmark configurations and matching repeats without updating immutable rows."""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"


def upgrade() -> None:
    op.create_index(
        "ix_benchmark_configuration",
        "benchmark_runs",
        ["task_set_sha256", sa.text("(pins ->> 'provider')"), sa.text("(pins ->> 'model')")],
    )
    op.create_index(
        "ix_benchmark_repeat", "benchmark_results", ["benchmark_id", "repeat", "task_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_benchmark_repeat", table_name="benchmark_results")
    op.drop_index("ix_benchmark_configuration", table_name="benchmark_runs")
