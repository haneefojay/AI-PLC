"""agent runs keep their model settings; benchmark runs and their spending (runs.md 10a and 11)

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-23 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

GUARD = """
CREATE OR REPLACE FUNCTION runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    stored integer;
    stored_passed integer;
    traces integer;
BEGIN
    IF OLD.status IN ('passed', 'failed', 'cancelled', 'timed_out', 'error') THEN
        IF (to_jsonb(NEW) - 'created_by_user_id') IS DISTINCT FROM
           (to_jsonb(OLD) - 'created_by_user_id') THEN
            RAISE EXCEPTION 'run % has finished and cannot change', OLD.id;
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.mode='agent' AND (NEW.spec_version_id IS DISTINCT FROM OLD.spec_version_id
        OR NEW.mode<>OLD.mode OR NEW.verification_level<>OLD.verification_level
        OR NEW.plant_version<>OLD.plant_version OR NEW.plan<>OLD.plan) THEN
        RAISE EXCEPTION 'agent verification inputs are immutable';
    END IF;
    {pins}IF NEW.status='passed' AND (NEW.program_id IS NULL OR NEW.scenarios_total<1) THEN
        RAISE EXCEPTION 'no verification evidence';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.mode='agent' AND OLD.status='simulating' AND NEW.status='compiling')
        OR (OLD.status = 'queued'
            AND NEW.status IN ('compiling', 'cancelled', 'timed_out', 'error'))
        OR (OLD.status = 'compiling'
            AND NEW.status IN ('simulating', 'cancelled', 'timed_out', 'error'))
        OR (OLD.status {refused} AND NEW.status = 'failed'
            AND NEW.failure_category = 'compile_error')
        OR (OLD.status = 'simulating'
            AND NEW.status IN ('evaluating', 'cancelled', 'timed_out', 'error'))
        OR (OLD.status = 'evaluating'
            AND NEW.status IN ('passed', 'failed', 'cancelled', 'timed_out', 'error'))
    ) THEN
        RAISE EXCEPTION 'run % cannot move from % to %', OLD.id, OLD.status, NEW.status;
    END IF;
    IF NEW.status = 'passed'
       OR (NEW.status = 'failed' AND NEW.failure_category = 'assertions_failed') THEN
        SELECT count(*), count(*) FILTER (WHERE outcome = 'passed')
            INTO stored, stored_passed FROM run_scenarios WHERE run_id = NEW.id;
        SELECT count(*) INTO traces FROM run_traces WHERE run_id = NEW.id;
        IF stored <> NEW.scenarios_total OR traces <> NEW.scenarios_total THEN
            RAISE EXCEPTION 'run % needs every scenario and trace stored to be %',
                NEW.id, NEW.status;
        END IF;
        IF NEW.status = 'passed' AND stored_passed <> stored THEN
            RAISE EXCEPTION 'run % has a failed scenario and cannot pass', NEW.id;
        END IF;
        IF NEW.status = 'failed' AND stored_passed = stored THEN
            RAISE EXCEPTION 'run % has no failed scenario', NEW.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
"""
PINS = """IF NEW.agent_config IS DISTINCT FROM OLD.agent_config
        OR NEW.benchmark_id IS DISTINCT FROM OLD.benchmark_id THEN
        RAISE EXCEPTION 'the pinned settings of run % are immutable', OLD.id;
    END IF;
    """
FAILURE = """COALESCE(((status IN ('queued', 'compiling', 'simulating', 'evaluating', 'passed')
 AND failure_category IS NULL)
 OR (status = 'failed' AND failure_category IN ('compile_error', 'assertions_failed'))
 OR (status = 'cancelled' AND failure_category = 'cancelled')
 OR (status = 'timed_out' AND failure_category = 'time_limit')
 OR (status = 'error' AND failure_category IN ('sandbox_error', 'runtime_error',
 'plant_not_polled', 'trace_invalid', 'worker_lost', 'worker_shutdown', 'internal',
 'provider_error', 'ai_paused', 'budget_exhausted'{more}))), false)"""


def guards(pinned: bool) -> None:
    refused = "IN ('compiling', 'simulating')" if pinned else "= 'compiling'"
    op.execute(GUARD.replace("{pins}", PINS if pinned else "").replace("{refused}", refused))
    op.drop_constraint("failure_category", "runs", type_="check")
    more = ", 'no_usable_program'" if pinned else ""
    op.create_check_constraint("failure_category", "runs", FAILURE.replace("{more}", more))


def upgrade() -> None:
    op.add_column("runs", sa.Column("agent_config", postgresql.JSONB(), nullable=True))
    op.add_column("runs", sa.Column("benchmark_id", sa.Uuid(), nullable=True))
    op.create_index(
        "ix_runs_benchmark",
        "runs",
        ["benchmark_id"],
        postgresql_where=sa.text("benchmark_id IS NOT NULL"),
    )
    op.add_column("agent_log_entries", sa.Column("answer", sa.Text(), nullable=True))
    op.add_column("usage_ledger", sa.Column("benchmark_id", sa.Uuid(), nullable=True))
    op.create_index(
        "ix_usage_benchmark",
        "usage_ledger",
        ["benchmark_id"],
        postgresql_where=sa.text("benchmark_id IS NOT NULL"),
    )
    guards(True)


def downgrade() -> None:
    guards(False)
    op.drop_index("ix_usage_benchmark", table_name="usage_ledger")
    op.drop_column("usage_ledger", "benchmark_id")
    op.drop_column("agent_log_entries", "answer")
    op.drop_index("ix_runs_benchmark", table_name="runs")
    op.drop_column("runs", "benchmark_id")
    op.drop_column("runs", "agent_config")
