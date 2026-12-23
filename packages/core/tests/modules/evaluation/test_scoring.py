"""Scoring against cases worked out by hand (docs/specs/benchmark.md section 4)."""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest

from aiplc_core.modules.evaluation.models import BenchmarkResult, BenchmarkRun
from aiplc_core.modules.evaluation.report import build_summary, to_csv
from aiplc_core.modules.evaluation.scoring import Judgement, Stage, changes, outcome

SCENARIOS = [("normal", False), ("stuck", True), ("jammed", True)]


@pytest.mark.parametrize(
    ("judgement", "passed", "reason", "checks", "faults"),
    [
        (None, False, "refused_format", [], 0),
        (Judgement(False), False, "compile_error", [], 0),
        (Judgement(True), True, None, [], 2),
        (Judgement(True, (("normal", "A1"),)), False, "failed_check", ["A1"], 2),
        (
            Judgement(True, (("stuck", "A2"), ("stuck", "A1"))),
            False,
            "failed_check",
            ["A1", "A2"],
            1,
        ),
        # A broken safety rule is the reason whatever else failed.
        (
            Judgement(True, (("normal", "A1"), ("jammed", "SR-ESTOP"))),
            False,
            "safety_rule",
            ["A1", "SR-ESTOP"],
            1,
        ),
    ],
)
def test_the_reason_a_program_failed(
    judgement: Judgement | None, passed: bool, reason: str | None, checks: list[str], faults: int
) -> None:
    assert outcome(judgement, SCENARIOS) == {
        "passed": passed,
        "reason": reason,
        "failed_checks": checks,
        "fault_scenarios": 2,
        "fault_scenarios_passed": faults,
    }


def test_a_result_of_another_task_is_never_scored() -> None:
    with pytest.raises(ValueError, match="scenario"):
        outcome(Judgement(True, (("held", "A1"),)), SCENARIOS)


def test_a_run_without_a_verdict_is_never_scored() -> None:
    report: dict[str, Any] = {"status": "error", "compile": {"ok": True}, "scenarios": []}
    with pytest.raises(ValueError, match="verdict"):
        Judgement.of_report(report)
    report = {
        "status": "failed",
        "compile": {"ok": True},
        "scenarios": [{"id": "a", "outcome": "not_run", "assertions": []}],
    }
    with pytest.raises(ValueError, match="every scenario"):
        Judgement.of_report(report)
    failed = [{"id": "A1", "status": "failed"}, {"id": "A2", "status": "passed"}]
    report["scenarios"] = [{"id": "a", "outcome": "failed", "assertions": failed}]
    assert Judgement.of_report(report).failures == (("a", "A1"),)


def test_gained_and_lost_are_counted_in_both_directions() -> None:
    before = {"a": True, "b": False, "c": True, "d": False}
    after = {"a": True, "b": True, "c": False, "d": False}
    assert changes(before, after) == (["b"], ["c"])
    with pytest.raises(ValueError):
        changes(before, {"a": True})


BROKEN = Judgement(False)
GOOD = Judgement(True)
BAD = Judgement(True, (("stuck", "A1"),))


def _row(
    task: str, status: str, *parts: tuple[Judgement | None, Judgement | None]
) -> BenchmarkResult:
    stages = {
        stage.value: {
            "visible": outcome(visible, SCENARIOS),
            "held_out": outcome(
                held and Judgement(held.compiled, tuple(("other", c) for _, c in held.failures)),
                [("other", True)],
            ),
        }
        for stage, (visible, held) in zip(Stage, parts, strict=False)
    }
    effort = {"input_tokens": 100, "output_tokens": 50, "cost_usd": 0.25}
    return BenchmarkResult(
        task_id=task,
        repeat=1,
        position=0,
        status=status,
        dropped_reason="sandbox_error" if status == "dropped" else None,
        stages=stages or None,
        baseline={"program_id": None, "reason": None, **effort},
        agent={"rounds": 2, "calls": 3, "seconds": 60.0, "limit_reached": False, **effort},
    )


def test_the_summary_counts_what_was_scored() -> None:
    pins = {
        "provider": "anthropic",
        "model": "m",
        "input_usd_per_million": "4",
        "output_usd_per_million": "20",
        "max_output_tokens": 16000,
        "timeout_seconds": 300,
        "round_cap": 5,
        "ladder_retries": 3,
        "prompt_version": 3,
        "prompt_sha256": "x",
        "st_prompt_version": 1,
        "st_prompt_sha256": "y",
    }
    run = BenchmarkRun(
        id=uuid.uuid4(),
        status="finished",
        task_set="v1",
        task_set_sha256="sha256:0",
        repeats=1,
        seed=1,
        pins=pins,
        environment=None,
        created_at=datetime(2026, 12, 23, tzinfo=UTC),
    )
    rows = [
        # first answer refused, corrected but wrong, repaired; the baseline does not compile
        _row("a", "scored", (None, None), (BAD, GOOD), (GOOD, GOOD), (BROKEN, BROKEN)),
        # passes at once on the visible scenarios, and never on the held-out one
        _row("b", "scored", (GOOD, BAD), (GOOD, BAD), (GOOD, BAD), (GOOD, GOOD)),
        _row("c", "dropped"),
    ]
    facts = {t: {"title": t, "level": 1, "plant": "motor-start-stop"} for t in "abc"}
    summary = build_summary(
        run, rows, facts, spent_usd_micros=1_250_000, not_publishable=["because"]
    )
    assert (summary.scored, summary.planned, summary.descriptive_only) == (2, 3, True)
    held_out = {s.stage: (s.held_out.passed, s.held_out.total) for s in summary.stages}
    # The dropped repeat is in no stage and not in the baseline either.
    assert held_out == {
        "first_answer": (0, 2),
        "validated": (1, 2),
        "repaired": (1, 2),
        "structured_text": (1, 2),
    }
    visible = {s.stage: s.visible.passed for s in summary.stages}
    assert visible == {"first_answer": 1, "validated": 1, "repaired": 2, "structured_text": 1}
    first = summary.stages[0]
    assert first.reasons_visible == {"refused_format": 1}
    assert first.reasons_held_out == {"refused_format": 1, "failed_check": 1}
    assert (first.compiled.passed, summary.stages[1].compiled.passed) == (1, 2)
    assert (first.fault_scenarios.passed, first.fault_scenarios.total) == (2, 4)
    assert summary.stages[1].fault_scenarios.passed == 3
    against = {(c.before, c.after): c.held_out for c in summary.comparisons}
    assert against["first_answer", "repaired"].gained == ["a#1"]
    plain = against["structured_text", "repaired"]
    assert (plain.gained, plain.lost) == (["a#1"], ["b#1"])
    assert [(d.task, d.reason) for d in summary.dropped] == [("c", "sandbox_error")]
    assert summary.effort.agent_cost_usd == 0.5
    assert summary.effort.total_cost_usd == 1.25
    assert summary.tasks[2].results == []
    assert summary.not_publishable == ["because"]

    lines = list(csv.DictReader(io.StringIO(to_csv(summary))))
    assert len(lines) == 8
    assert [line["stage"] for line in lines[:4]] == [s.value for s in Stage]
    assert lines[0]["held_out_reason"] == "refused_format"
    assert (lines[2]["agent_rounds"], lines[3]["agent_rounds"]) == ("2", "")


def test_nothing_scored_has_no_rate() -> None:
    from aiplc_core.modules.evaluation.report import rate

    assert rate(0, 0).rate is None
