"""The run report (docs/specs/runs.md section 6), built only from stored results."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError
from aiplc_core.modules.runs.events import iso
from aiplc_core.modules.runs.models import AssertionResultRow, Run, RunScenario, RunStatus
from aiplc_core.modules.runs.programs import ProgramService

VERIFICATION_LEVEL = "reference_plant"
DRAFT_LABEL = "Draft — requires engineer review"
NOT_FINISHED = "This run has not finished yet."


def _time(value: Any) -> str | None:
    return iso(value) if value is not None else None


class ReportService:
    def __init__(self, programs: ProgramService) -> None:
        self._programs = programs

    async def build(self, db: AsyncSession, run: Run) -> dict[str, Any]:
        if not RunStatus(run.status).terminal:
            raise ConflictError(NOT_FINISHED)
        program = (
            await self._programs.get(db, run.organization_id, run.program_id)
            if run.program_id
            else None
        )
        stored = {
            row.scenario_id: row
            for row in await db.scalars(select(RunScenario).where(RunScenario.run_id == run.id))
        }
        results: dict[uuid.UUID, list[AssertionResultRow]] = {}
        for row in await db.scalars(
            select(AssertionResultRow)
            .where(AssertionResultRow.run_id == run.id)
            .order_by(AssertionResultRow.position)
        ):
            results.setdefault(row.run_scenario_id, []).append(row)

        scenarios: list[dict[str, Any]] = []
        for planned in run.plan["scenarios"]:
            row = stored.get(planned["id"])
            scenarios.append(
                {
                    "id": planned["id"],
                    "description": planned["description"],
                    # Plans stored before scenarios had starting conditions do not name them.
                    "initial": planned.get("initial", {}),
                    "faults": planned["faults"],
                    "duration_ms": planned["duration_ms"],
                    "outcome": row.outcome if row is not None else "not_run",
                    "trace_sha256": row.trace_sha256 if row is not None else None,
                    "assertions": [
                        {
                            "id": result.assertion_id,
                            "fixed": result.fixed,
                            "text": result.text,
                            "expression": result.expression,
                            "status": result.status,
                            "checks": result.checks,
                            "failures": result.failures,
                        }
                        for result in (results.get(row.id, []) if row is not None else [])
                    ],
                }
            )
        ran = [s for s in scenarios if s["outcome"] != "not_run"]
        compile_result = run.compile_result or {"ok": False, "diagnostics": []}
        status = RunStatus(run.status)
        show_error = status in {RunStatus.ERROR, RunStatus.TIMED_OUT, RunStatus.CANCELLED}
        return {
            "run_id": str(run.id),
            "status": run.status,
            "failure_category": run.failure_category,
            "verification_level": run.verification_level,
            "verification_limit": (
                "The AI helped design both the program and the confirmed plant. "
                "A shared misunderstanding can pass these checks."
                if run.verification_level == "composed_plant"
                else None
            ),
            "draft_label": DRAFT_LABEL,
            "scripted": run.scripted,
            "program": {
                "id": str(program.id),
                "version": program.version,
                "sha256": program.sha256,
                "scripted": program.scripted,
            }
            if program
            else None,
            "plant": {
                "id": run.plant_id,
                "name": run.plan["plant_name"],
                "version": run.plant_version,
            },
            "summary": {
                "scenarios_total": run.scenarios_total,
                "scenarios_passed": sum(1 for s in ran if s["outcome"] == "passed"),
                "scenarios_not_run": len(scenarios) - len(ran),
                "assertions_checked": sum(len(s["assertions"]) for s in ran),
                "assertions_failed": sum(
                    1 for s in ran for a in s["assertions"] if a["status"] == "failed"
                ),
            },
            "compile": {
                "ok": bool(compile_result.get("ok")),
                "diagnostics": compile_result.get("diagnostics", []),
            },
            "scenarios": scenarios,
            "provenance": run.provenance,
            "error": {"message": run.error_message or "The run did not finish."}
            if show_error
            else None,
            "created_at": _time(run.created_at),
            "started_at": _time(run.started_at),
            "finished_at": _time(run.finished_at),
        }
