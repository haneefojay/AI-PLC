"""Pydantic models of a simulation trace (``trace.v1``).

They mirror ``schemas/trace.schema.json`` (the source of truth; meaning in
``docs/specs/trace-format.md``). The API returns these models, so the OpenAPI document describes
the same shape.
"""

from __future__ import annotations

import hashlib
import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from aiplc_simulator.assertions.evaluate import Samples


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TracePlant(_Model):
    id: str
    version: str = Field(description="The plant's version hash, `sha256:` + 64 hex digits.")


class TraceSignal(_Model):
    name: str = Field(description="An I/O tag, or `<component>.<state>` for plant state.")
    kind: Literal["input", "output", "state"]
    type: Literal["BOOL", "INT", "REAL"]
    source: Literal["operator", "plant", "plc"]
    iec_location: str | None
    unit: str | None
    faulted: bool = Field(description="True when an active fault overrides or freezes it.")
    actual_signal: str | None = Field(
        default=None,
        description=(
            "On a faulted signal, the state signal that carries what it should have read "
            "(trace-format.md §7); null otherwise."
        ),
    )
    values: list[bool | int | float] = Field(description="One value per entry of `t_ms`.")


class ActionEvent(_Model):
    t_ms: int
    type: Literal["action"]
    signal: str
    value: bool | int


class FaultEvent(_Model):
    t_ms: int
    type: Literal["fault_on", "fault_off"]
    fault: str


class TraceFailure(_Model):
    start_ms: int
    end_ms: int = Field(description="Exclusive.")
    message: str


class AssertionResult(_Model):
    id: str
    fixed: bool = Field(description="True for the fixed safety rules (`SR-…`).")
    text: str
    expression: str
    status: Literal["passed", "failed"]
    checks: int
    failures: list[TraceFailure]


class ToolIdentity(_Model):
    name: str
    version: str


class RuntimeIdentity(_Model):
    version: str
    image: str


class TraceTiming(_Model):
    step_ms: int
    scan_ms: int
    poll_ms: int
    estop_budget_ms: int


class Provenance(_Model):
    plant_version: str
    program_sha256: str
    compiler: ToolIdentity
    runtime: RuntimeIdentity
    simulator_version: str
    seed: int
    timing: TraceTiming


class TraceStats(_Model):
    modbus_requests: int
    late_steps: int
    scan_count: int | None = Field(description="Null: Runtime v4 does not expose a scan count.")


class Trace(_Model):
    """One scenario run (`trace.v1`)."""

    version: Literal[1] = 1
    plant: TracePlant
    scenario: str
    faults: list[str]
    step_ms: int
    duration_ms: int
    t_ms: list[int]
    signals: list[TraceSignal]
    events: list[ActionEvent | FaultEvent]
    assertions: list[AssertionResult]
    outcome: Literal["passed", "failed"]
    provenance: Provenance
    stats: TraceStats

    def samples(self) -> Samples:
        return Samples(
            values={signal.name: signal.values for signal in self.signals},
            count=len(self.t_ms),
            step_ms=self.step_ms,
        )

    def signal(self, name: str) -> TraceSignal:
        for signal in self.signals:
            if signal.name == name:
                return signal
        raise KeyError(name)

    def result(self, assertion_id: str) -> AssertionResult:
        for result in self.assertions:
            if result.id == assertion_id:
                return result
        raise KeyError(assertion_id)


def canonical_json(trace: Trace) -> str:
    """The canonical JSON text of a trace: sorted keys, no whitespace, UTF-8 characters kept.

    Its SHA-256 identifies a stored run trace (ADR-0016 §2); the sandbox driver sends exactly
    this text and the worker recomputes it to check what it received.
    """
    return json.dumps(
        trace.model_dump(mode="json"), sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )


def canonical_sha256(text: str) -> str:
    """SHA-256 (lowercase hex) of canonical JSON text encoded as UTF-8."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
