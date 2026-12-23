"""What a program's results mean (docs/specs/benchmark.md sections 3 and 4). Pure functions."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

SAFETY_PREFIX = "SR-"


class Stage(StrEnum):
    FIRST_ANSWER = "first_answer"
    VALIDATED = "validated"
    REPAIRED = "repaired"
    STRUCTURED_TEXT = "structured_text"


#: The pairs of stages whose gained and lost tasks are reported.
COMPARED: tuple[tuple[Stage, Stage], ...] = (
    (Stage.FIRST_ANSWER, Stage.VALIDATED),
    (Stage.VALIDATED, Stage.REPAIRED),
    (Stage.FIRST_ANSWER, Stage.REPAIRED),
    (Stage.STRUCTURED_TEXT, Stage.REPAIRED),
)


class Reason(StrEnum):
    REFUSED_FORMAT = "refused_format"
    COMPILE_ERROR = "compile_error"
    SAFETY_RULE = "safety_rule"
    FAILED_CHECK = "failed_check"


@dataclass(frozen=True)
class Judgement:
    """What the bench said about one program: did it compile, and which checks failed where."""

    compiled: bool
    failures: tuple[tuple[str, str], ...] = ()

    @staticmethod
    def of_round(result: Mapping[str, Any]) -> Judgement:
        """From a round of an agent run, which was judged on every visible scenario."""
        return Judgement(
            compiled=bool(result["compile"]["ok"]),
            failures=tuple((f["scenario"], f["id"]) for f in result["failures"]),
        )

    @staticmethod
    def of_report(report: Mapping[str, Any]) -> Judgement:
        """From the report of a finished run with a verdict (``passed`` or ``failed``)."""
        if report["status"] not in ("passed", "failed"):
            raise ValueError("The run has no verdict")
        if not report["compile"]["ok"]:
            return Judgement(compiled=False)
        if any(s["outcome"] == "not_run" for s in report["scenarios"]):
            raise ValueError("The run did not judge every scenario")
        return Judgement(
            compiled=True,
            failures=tuple(
                (scenario["id"], assertion["id"])
                for scenario in report["scenarios"]
                for assertion in scenario["assertions"]
                if assertion["status"] == "failed"
            ),
        )


def outcome(judgement: Judgement | None, scenarios: Sequence[tuple[str, bool]]) -> dict[str, Any]:
    """One part (visible or held out) of a stage; None means that there was no program.

    ``scenarios`` holds each scenario's id and whether it has a fault.
    """
    faulty = {name for name, fault in scenarios if fault}
    if judgement is None or not judgement.compiled:
        reason = Reason.REFUSED_FORMAT if judgement is None else Reason.COMPILE_ERROR
        failed: list[str] = []
        fault_passed = 0
    else:
        known = {name for name, _ in scenarios}
        if {scenario for scenario, _ in judgement.failures} - known:
            raise ValueError("A result names a scenario that the task does not have")
        failed = sorted({check for _, check in judgement.failures})
        safety = any(check.startswith(SAFETY_PREFIX) for check in failed)
        reason = Reason.SAFETY_RULE if safety else Reason.FAILED_CHECK if failed else None
        fault_passed = len(faulty - {scenario for scenario, _ in judgement.failures})
    return {
        "passed": reason is None,
        "reason": reason.value if reason else None,
        "failed_checks": failed,
        "fault_scenarios": len(faulty),
        "fault_scenarios_passed": fault_passed,
    }


def changes(before: Mapping[str, bool], after: Mapping[str, bool]) -> tuple[list[str], list[str]]:
    """The repeats that pass only after (gained) and only before (lost)."""
    if before.keys() != after.keys():
        raise ValueError("Compare the same repeats")
    gained = [key for key in before if after[key] and not before[key]]
    lost = [key for key in before if before[key] and not after[key]]
    return gained, lost


def mean(values: Iterable[float]) -> float | None:
    found = list(values)
    return sum(found) / len(found) if found else None
