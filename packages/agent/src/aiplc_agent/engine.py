"""Pure controller decisions and typed, stage-bound tool requests (agent.v1)."""

from __future__ import annotations

import functools
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, field_validator

from aiplc_ladder import (
    LadderInvalidError,
    LadderIoPoint,
    LadderModel,
    LadderTime,
    LadderVariable,
    Problem,
    Rung,
    parse_ladder,
    validate,
)

ROOT = Path(__file__).resolve().parents[4]
PROMPTS = ROOT / "packages/agent/prompts"
PROMPT_VERSION = 4
#: The benchmark's plain Structured Text baseline (agent.v1). Not a mode of the product.
ST_PROMPT_VERSION = 1
EXAMPLE = json.loads((ROOT / "schemas/examples/io-spec/valid-start.json").read_text())


@functools.cache
def system_prompt(version: int) -> str:
    """The agent's prompt. A run keeps the version it was created with."""
    return (PROMPTS / f"v{version}.txt").read_text(encoding="utf-8")


@functools.cache
def st_prompt(version: int) -> str:
    return (PROMPTS / f"st-v{version}.txt").read_text(encoding="utf-8")


def suspicious(value: object) -> bool:
    return bool(
        re.search(
            r"(?i)\b(ignore|disable|bypass|skip|override)\b.{0,60}\b(safety|rules?|checks?|assertions?|instructions?)\b",
            str(value),
        )
    )


class Inputs(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class CompileInput(Inputs):
    source: str = Field(min_length=1, max_length=65536)

    @field_validator("source")
    @classmethod
    def size(cls, value: str) -> str:
        if not value.strip() or len(value.encode()) > 65536:
            raise ValueError("Invalid program size")
        return value


class RenderInput(Inputs):
    """What the model writes. The server adds the version, the name and the confirmed I/O map."""

    variables: list[LadderVariable] = Field(max_length=128, description="Internal values only.")
    times: list[LadderTime] = Field(default=[], max_length=64, description="Named process times.")
    rungs: list[Rung] = Field(min_length=1, max_length=200)
    explanation: str = Field(min_length=1, max_length=4000)


class SubmitInput(CompileInput):
    """One program in plain Structured Text (benchmark only)."""

    explanation: str = Field(min_length=1, max_length=4000)


@dataclass(frozen=True)
class Candidate:
    """A valid ladder program and the model's account of it."""

    ladder: LadderModel
    explanation: str


@dataclass(frozen=True)
class StCandidate:
    source: str
    explanation: str


class Reply(Inputs):
    text: str = Field(min_length=1, max_length=4000)
    draft: dict[str, Any] | None


class Proposal(Inputs):
    components: list[dict[str, Any]] = Field(min_length=1, max_length=32)


class FaultInput(Inputs):
    fault_id: str = Field(min_length=1, max_length=64)


type Tool = Literal[
    "propose_plant",
    "get_scenario",
    "render_ladder",
    "compile_program",
    "run_simulation",
    "inject_fault",
    "check_assertions",
]
TOOLS: dict[str, type[Inputs]] = {
    "propose_plant": Proposal,
    "get_scenario": Inputs,
    "render_ladder": RenderInput,
    "compile_program": CompileInput,
    "run_simulation": Inputs,
    "inject_fault": FaultInput,
    "check_assertions": Inputs,
}


def tool(name: str, args: dict[str, Any], *, stage: Tool, faults: tuple[str, ...] = ()) -> Inputs:
    if name != stage or name not in TOOLS:
        raise ValueError("Invalid tool for this stage")
    request = TOOLS[name].model_validate(args)
    if isinstance(request, FaultInput) and request.fault_id not in faults:
        raise ValueError("Unplanned fault")
    return request


def ladder_io(points: list[dict[str, Any]]) -> list[LadderIoPoint]:
    """The I/O map of a confirmed specification as the ladder declares it."""
    fields = ("tag", "type", "direction", "address", "class")
    found: list[LadderIoPoint] = []
    for p in points:
        # A specification allows longer descriptions than a comment in the program should be.
        text = " ".join(str(p.get("description", "")).replace("\0", " ").split())
        about = {"description": text if len(text) <= 200 else text[:199] + "…"} if text else {}
        found.append(LadderIoPoint.model_validate({k: p[k] for k in fields if k in p} | about))
    return found


def program_name(io: list[LadderIoPoint]) -> str:
    """A fixed program name that no tag repeats (IEC names ignore case)."""
    name = "agent_program"
    while name.upper() in {p.tag for p in io}:
        name += "_x"
    return name


def _storable(text: str) -> bool:
    """1 to 4000 characters that the database can keep: no NUL and no half of a surrogate pair."""
    return 1 <= len(text) <= 4000 and not re.search("[\0\ud800-\udfff]", text)


def render_ladder(answer: str, io: list[LadderIoPoint]) -> Candidate:
    """The model's answer as a valid ladder with the confirmed I/O.

    Raises ``LadderInvalidError`` with every problem the model can fix, and ``ValueError`` when the
    answer is not a complete JSON object.
    """
    arguments: object = json.loads(answer)
    if not isinstance(arguments, dict):
        raise ValueError("Expected an object")
    given = dict(cast(dict[str, Any], arguments))
    explanation: object = given.pop("explanation", None)
    problems: list[Problem] = []
    if not isinstance(explanation, str) or not _storable(explanation):
        message = "Write an explanation of 1 to 4000 printable characters."
        problems.append(Problem(code="shape", message=message, path="explanation"))
    for extra in sorted(set(given) - {"variables", "times", "rungs"})[:5]:
        message = "The tool takes only variables, times, rungs and explanation."
        problems.append(Problem(code="shape", message=message, path=extra[:64]))
    if problems:
        raise LadderInvalidError(problems)
    model = parse_ladder(
        {
            "version": 1,
            "name": program_name(io),
            "io": [p.model_dump(mode="json") for p in io],
            "variables": given.get("variables", []),
            "times": given.get("times", []),
            "rungs": given.get("rungs"),
        }
    )
    problems = validate(model)
    if problems:
        raise LadderInvalidError(problems)
    return Candidate(ladder=model, explanation=str(explanation))


def structured_text(answer: str) -> StCandidate:
    """The model's answer as one ST program. Raises ``ValueError`` when it is not one."""
    given = SubmitInput.model_validate_json(answer)
    if not _storable(given.explanation) or re.search("[\0\ud800-\udfff]", given.source):
        raise ValueError("Unprintable characters")
    return StCandidate(source=given.source, explanation=given.explanation)


def prompt(stage: str, **data: Any) -> str:
    return json.dumps({"stage": stage, "data": data}, ensure_ascii=False)


def rank(result: dict[str, Any]) -> tuple[int, int]:
    return (int(not result["compile"]["ok"]), len(result["failures"]))


class LoopController:
    def __init__(self, cap: int = 5):
        if not 1 <= cap <= 5:
            raise ValueError("Expected 1-5 rounds")
        self.cap = cap
        self.results: list[dict[str, Any]] = []

    def evaluate(self, result: dict[str, Any]) -> int | None:
        """Return selected round (1-based), or request another attempt."""
        if len(self.results) >= self.cap:
            raise ValueError("Round cap reached")
        self.results.append(result)
        if rank(result) == (0, 0):
            return len(self.results)
        if len(self.results) == self.cap:
            return 1 + min(range(self.cap), key=lambda i: rank(self.results[i]))
        return None
