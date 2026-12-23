"""long runs on real process times end at their first failure (runs.md section 12)

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-23 21:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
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
    IF NEW.agent_config IS DISTINCT FROM OLD.agent_config
        OR NEW.benchmark_id IS DISTINCT FROM OLD.benchmark_id{lane} THEN
        RAISE EXCEPTION 'the pinned settings of run % are immutable', OLD.id;
    END IF;
    IF NEW.status='passed' AND (NEW.program_id IS NULL OR NEW.scenarios_total<1) THEN
        RAISE EXCEPTION 'no verification evidence';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.mode='agent' AND OLD.status='simulating' AND NEW.status='compiling')
        OR (OLD.status = 'queued'
            AND NEW.status IN ('compiling', 'cancelled', 'timed_out', 'error'))
        OR (OLD.status = 'compiling'
            AND NEW.status IN ('simulating', 'cancelled', 'timed_out', 'error'))
        OR (OLD.status IN ('compiling', 'simulating') AND NEW.status = 'failed'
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
{long}        IF stored <> NEW.scenarios_total OR traces <> NEW.scenarios_total THEN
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
LANE = "\n        OR NEW.lane IS DISTINCT FROM OLD.lane"
LONG = """        IF NEW.lane = 'long' AND NEW.status = 'failed' THEN
            IF stored < 1 OR stored > NEW.scenarios_total OR traces <> stored
               OR stored - stored_passed <> 1 THEN
                RAISE EXCEPTION 'long run % needs its one failed scenario and every trace', NEW.id;
            END IF;
            RETURN NEW;
        END IF;
"""


def guard(long: bool) -> None:
    op.execute(
        GUARD.replace("{lane}", LANE if long else "").replace("{long}", LONG if long else "")
    )


def upgrade() -> None:
    op.add_column(
        "runs", sa.Column("lane", sa.String(16), nullable=False, server_default="standard")
    )
    op.add_column("runs", sa.Column("scenario_started_at", sa.DateTime(timezone=True)))
    op.create_check_constraint("lane", "runs", "lane IN ('standard', 'long')")
    op.create_check_constraint("long_is_manual", "runs", "lane = 'standard' OR mode = 'manual'")
    guard(True)


def downgrade() -> None:
    guard(False)
    op.drop_constraint("long_is_manual", "runs", type_="check")
    op.drop_constraint("lane", "runs", type_="check")
    op.drop_column("runs", "scenario_started_at")
    op.drop_column("runs", "lane")
