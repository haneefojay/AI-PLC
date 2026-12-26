"""Build a benchmark's summary from its stored results, and write it as JSON or CSV."""

from __future__ import annotations

import csv
import io
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from aiplc_core.modules.evaluation.analysis import statistics
from aiplc_core.modules.evaluation.models import BenchmarkResult, BenchmarkRun, RepeatStatus
from aiplc_core.modules.evaluation.schemas import (
    Changed,
    Comparison,
    Dropped,
    Effort,
    Environment,
    ModelInfo,
    Rate,
    RepeatResult,
    StageSummary,
    Summary,
    TaskResult,
    TaskSetInfo,
)
from aiplc_core.modules.evaluation.scoring import COMPARED, Reason, Stage, changes, mean

PARTS = ("visible", "held_out")


def rate(passed: int, total: int) -> Rate:
    return Rate(passed=passed, total=total, rate=round(passed / total, 4) if total else None)


def _parts(rows: Iterable[BenchmarkResult], stage: Stage, part: str) -> list[dict[str, Any]]:
    return [(row.stages or {})[stage.value][part] for row in rows]


def _stage(rows: Sequence[BenchmarkResult], stage: Stage) -> StageSummary:
    visible, held_out = (_parts(rows, stage, part) for part in PARTS)
    no_program = {Reason.REFUSED_FORMAT.value, Reason.COMPILE_ERROR.value}
    return StageSummary.model_validate(
        {
            "stage": stage.value,
            "held_out": rate(sum(p["passed"] for p in held_out), len(rows)),
            "visible": rate(sum(p["passed"] for p in visible), len(rows)),
            "compiled": rate(sum(p["reason"] not in no_program for p in visible), len(rows)),
            "fault_scenarios": rate(
                sum(p["fault_scenarios_passed"] for p in visible),
                sum(p["fault_scenarios"] for p in visible),
            ),
            "reasons_visible": Counter(p["reason"] for p in visible if p["reason"]),
            "reasons_held_out": Counter(p["reason"] for p in held_out if p["reason"]),
        }
    )


def _changed(rows: Sequence[BenchmarkResult], before: Stage, after: Stage, part: str) -> Changed:
    def passes(stage: Stage) -> dict[str, bool]:
        return {
            f"{row.task_id}#{row.repeat}": (row.stages or {})[stage.value][part]["passed"]
            for row in rows
        }

    gained, lost = changes(passes(before), passes(after))
    return Changed(gained=gained, lost=lost)


def build_summary(
    run: BenchmarkRun,
    results: Sequence[BenchmarkResult],
    tasks: Mapping[str, Mapping[str, Any]],
    *,
    spent_usd_micros: int,
    not_publishable: list[str],
) -> Summary:
    """``tasks`` holds each task's title, level and plant by id, in the order to show them."""
    rows = [row for row in results if row.status == RepeatStatus.SCORED]
    agents = [row.agent or {} for row in rows]
    baselines = [row.baseline or {} for row in rows]
    summary = Summary(
        benchmark_id=run.id,
        task_set=TaskSetInfo(version=run.task_set, sha256=run.task_set_sha256, tasks=len(tasks)),
        model=ModelInfo.model_validate(run.pins),
        environment=(
            Environment.model_validate(run.environment)
            if Environment.model_fields.keys() <= (run.environment or {}).keys()
            else None
        ),
        seed=run.seed,
        repeats=run.repeats,
        scored=len(rows),
        planned=len(tasks) * run.repeats,
        descriptive_only=run.repeats == 1,
        not_publishable=not_publishable,
        started_at=run.created_at,
        finished_at=run.finished_at,
        stages=[_stage(rows, stage) for stage in Stage],
        comparisons=[
            Comparison.model_validate(
                {
                    "before": before.value,
                    "after": after.value,
                    **{part: _changed(rows, before, after, part) for part in PARTS},
                }
            )
            for before, after in COMPARED
        ],
        effort=Effort(
            mean_rounds=mean(a["rounds"] for a in agents),
            mean_seconds=mean(a["seconds"] for a in agents),
            agent_calls=sum(a["calls"] for a in agents),
            agent_tokens=sum(a["input_tokens"] + a["output_tokens"] for a in agents),
            agent_cost_usd=sum(a["cost_usd"] for a in agents),
            baseline_tokens=sum(b["input_tokens"] + b["output_tokens"] for b in baselines),
            baseline_cost_usd=sum(b["cost_usd"] for b in baselines),
            total_cost_usd=spent_usd_micros / 1_000_000,
        ),
        dropped=[
            Dropped(task=row.task_id, repeat=row.repeat, reason=row.dropped_reason or "")
            for row in results
            if row.status == RepeatStatus.DROPPED
        ],
        tasks=[
            TaskResult(
                id=task_id,
                title=about["title"],
                level=about["level"],
                plant=about["plant"],
                verification_method=about.get("verification_method", "reference_plant"),
                results=[
                    RepeatResult.model_validate(
                        {
                            "repeat": row.repeat,
                            "stages": row.stages,
                            "agent": row.agent,
                            "baseline": row.baseline,
                        }
                    )
                    for row in rows
                    if row.task_id == task_id
                ],
            )
            for task_id, about in tasks.items()
        ],
    )
    summary.statistics = statistics(summary)
    return summary


CSV_FIELDS = (
    "benchmark_id",
    "task_set",
    "provider",
    "model",
    "task",
    "level",
    "verification_method",
    "plant",
    "repeat",
    "stage",
    "visible_passed",
    "visible_reason",
    "visible_failed_checks",
    "fault_scenarios",
    "fault_scenarios_passed",
    "held_out_passed",
    "held_out_reason",
    "held_out_failed_checks",
    "held_out_fault_scenarios",
    "held_out_fault_scenarios_passed",
    "agent_rounds",
    "agent_calls",
    "agent_seconds",
    "limit_reached",
    "input_tokens",
    "output_tokens",
    "cost_usd",
)


def to_csv(summary: Summary) -> str:
    """One line per task, repeat and stage. The agent's three stages repeat its run's totals."""
    text = io.StringIO()
    writer = csv.DictWriter(text, CSV_FIELDS, lineterminator="\n")
    writer.writeheader()
    for task in summary.tasks:
        for result in task.results:
            for stage in Stage:
                found = getattr(result.stages, stage.value)
                agent = result.agent if stage is not Stage.STRUCTURED_TEXT else None
                effort = agent or result.baseline
                writer.writerow(
                    {
                        "benchmark_id": summary.benchmark_id,
                        "task_set": summary.task_set.version,
                        "provider": summary.model.provider,
                        "model": summary.model.model,
                        "task": task.id,
                        "level": task.level,
                        "verification_method": task.verification_method,
                        "plant": task.plant,
                        "repeat": result.repeat,
                        "stage": stage.value,
                        "visible_passed": found.visible.passed,
                        "visible_reason": found.visible.reason,
                        "visible_failed_checks": " ".join(found.visible.failed_checks),
                        "fault_scenarios": found.visible.fault_scenarios,
                        "fault_scenarios_passed": found.visible.fault_scenarios_passed,
                        "held_out_passed": found.held_out.passed,
                        "held_out_reason": found.held_out.reason,
                        "held_out_failed_checks": " ".join(found.held_out.failed_checks),
                        "held_out_fault_scenarios": found.held_out.fault_scenarios,
                        "held_out_fault_scenarios_passed": found.held_out.fault_scenarios_passed,
                        "agent_rounds": agent.rounds if agent else None,
                        "agent_calls": agent.calls if agent else None,
                        "agent_seconds": agent.seconds if agent else None,
                        "limit_reached": agent.limit_reached if agent else None,
                        "input_tokens": effort.input_tokens,
                        "output_tokens": effort.output_tokens,
                        "cost_usd": effort.cost_usd,
                    }
                )
    return text.getvalue()
