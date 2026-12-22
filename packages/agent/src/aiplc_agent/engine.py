"""Pure controller decisions and typed, stage-bound tool requests (agent.v1)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ROOT = Path(__file__).resolve().parents[4]
PROMPT = (ROOT / "packages/agent/prompts/v1.txt").read_text()
EXAMPLE = json.loads((ROOT / "schemas/examples/io-spec/valid-start.json").read_text())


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


class Candidate(CompileInput):
    explanation: str = Field(min_length=1, max_length=4000)


class Reply(Inputs):
    text: str = Field(min_length=1, max_length=4000)
    draft: dict[str, Any] | None


class FaultInput(Inputs):
    fault_id: str = Field(min_length=1, max_length=64)


type Tool = Literal[
    "get_scenario", "compile_program", "run_simulation", "inject_fault", "check_assertions"
]
TOOLS: dict[str, type[Inputs]] = {
    "get_scenario": Inputs,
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


def prompt(stage: str, **data: Any) -> str:
    return json.dumps({"stage": stage, "data": data}, ensure_ascii=False)


def rank(result: dict[str, Any]) -> tuple[int, int]:
    return (int(not result["compile"]["ok"]), len(result["failures"]))


class LoopController:
    def __init__(self, cap: int = 5, *, baseline: bool = False):
        if not 1 <= cap <= 5:
            raise ValueError("Expected 1-5 rounds")
        self.cap = 1 if baseline else cap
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
