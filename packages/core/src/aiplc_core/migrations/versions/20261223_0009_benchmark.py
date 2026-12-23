"""the benchmark's tasks, runs, results and published summaries (docs/specs/benchmark.md)

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-23 12:00:00
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NOW = sa.text("now()")


def _time(name: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=NOW, nullable=False)


def upgrade() -> None:
    op.create_table(
        "benchmark_tasks",
        sa.Column("task_set", sa.String(16), nullable=False),
        sa.Column("task_id", sa.String(64), nullable=False),
        sa.Column("sha256", sa.String(80), nullable=False),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column("plant", sa.String(64), nullable=False),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        _time("created_at"),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_benchmark_tasks")),
        sa.UniqueConstraint(
            "task_set", "task_id", name=op.f("uq_benchmark_tasks_task_set_task_id")
        ),
    )
    op.create_table(
        "benchmark_runs",
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("stopped", sa.String(300), nullable=True),
        sa.Column("task_set", sa.String(16), nullable=False),
        sa.Column("task_set_sha256", sa.String(80), nullable=False),
        sa.Column("repeats", sa.Integer(), nullable=False),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("pins", postgresql.JSONB(), nullable=False),
        sa.Column("limit_usd_micros", sa.BigInteger(), nullable=True),
        sa.Column("environment", postgresql.JSONB(), nullable=True),
        _time("created_at"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.CheckConstraint(
            "status IN ('running', 'interrupted', 'finished')",
            name=op.f("ck_benchmark_runs_status"),
        ),
        sa.CheckConstraint("repeats BETWEEN 1 AND 20", name=op.f("ck_benchmark_runs_repeats")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_benchmark_runs")),
    )
    op.create_table(
        "benchmark_results",
        sa.Column("benchmark_id", sa.Uuid(), nullable=False),
        sa.Column("task_id", sa.String(64), nullable=False),
        sa.Column("repeat", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("dropped_reason", sa.String(64), nullable=True),
        sa.Column("spec_id", sa.Uuid(), nullable=True),
        sa.Column("agent_run_id", sa.Uuid(), nullable=True),
        sa.Column("baseline", postgresql.JSONB(), nullable=True),
        sa.Column("runs", postgresql.JSONB(), nullable=False),
        sa.Column("stages", postgresql.JSONB(), nullable=True),
        sa.Column("agent", postgresql.JSONB(), nullable=True),
        _time("updated_at"),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.CheckConstraint(
            "status IN ('open', 'scored', 'dropped')", name=op.f("ck_benchmark_results_status")
        ),
        sa.CheckConstraint(
            "(status = 'scored') = (stages IS NOT NULL)"
            " AND (status = 'dropped') = (dropped_reason IS NOT NULL)",
            name=op.f("ck_benchmark_results_outcome"),
        ),
        sa.ForeignKeyConstraint(
            ["benchmark_id"],
            ["benchmark_runs.id"],
            name=op.f("fk_benchmark_results_benchmark_id_benchmark_runs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["agent_run_id"],
            ["runs.id"],
            name=op.f("fk_benchmark_results_agent_run_id_runs"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_benchmark_results")),
        sa.UniqueConstraint(
            "benchmark_id",
            "task_id",
            "repeat",
            name=op.f("uq_benchmark_results_benchmark_id_task_id_repeat"),
        ),
    )
    op.create_table(
        "benchmark_summaries",
        sa.Column("benchmark_id", sa.Uuid(), nullable=False),
        sa.Column("summary", postgresql.JSONB(), nullable=False),
        _time("published_at"),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["benchmark_id"],
            ["benchmark_runs.id"],
            name=op.f("fk_benchmark_summaries_benchmark_id_benchmark_runs"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_benchmark_summaries")),
        sa.UniqueConstraint("benchmark_id", name=op.f("uq_benchmark_summaries_benchmark_id")),
    )
    for table in ("benchmark_tasks", "benchmark_summaries"):
        op.execute(
            f"CREATE TRIGGER {table}_immutable BEFORE UPDATE ON {table} FOR EACH ROW "
            "EXECUTE FUNCTION aiplc_reject_update()"
        )
    op.execute(
        """
CREATE FUNCTION benchmark_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'finished' THEN
        RAISE EXCEPTION 'benchmark % is finished and cannot change', OLD.id;
    END IF;
    IF NEW.pins IS DISTINCT FROM OLD.pins OR NEW.task_set <> OLD.task_set
       OR NEW.task_set_sha256 <> OLD.task_set_sha256 OR NEW.repeats <> OLD.repeats
       OR NEW.seed <> OLD.seed
       -- What is known of the versions never changes; what was not known yet may be added.
       OR (OLD.environment IS NOT NULL
           AND (NEW.environment @> OLD.environment) IS NOT TRUE) THEN
        RAISE EXCEPTION 'the settings of benchmark % are immutable', OLD.id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER benchmark_runs_guarded BEFORE UPDATE ON benchmark_runs FOR EACH ROW
    EXECUTE FUNCTION benchmark_runs_guard();
CREATE FUNCTION benchmark_results_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- agent_run_id may still be cleared by its foreign key when the run is deleted.
    IF OLD.status <> 'open' AND (to_jsonb(NEW) - 'agent_run_id') IS DISTINCT FROM
       (to_jsonb(OLD) - 'agent_run_id') THEN
        RAISE EXCEPTION 'result % is final', OLD.id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER benchmark_results_guarded BEFORE UPDATE ON benchmark_results FOR EACH ROW
    EXECUTE FUNCTION benchmark_results_guard();
"""
    )


def downgrade() -> None:
    op.drop_table("benchmark_summaries")
    op.drop_table("benchmark_results")
    op.drop_table("benchmark_runs")
    op.drop_table("benchmark_tasks")
    op.execute("DROP FUNCTION benchmark_results_guard()")
    op.execute("DROP FUNCTION benchmark_runs_guard()")
