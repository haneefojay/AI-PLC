"""The sandbox driver's line protocol, version 1 (docs/specs/sandbox-protocol.md).

One JSON object per line on stdin (worker → driver) and stdout (driver → worker). These models
mirror ``schemas/sandbox-message.schema.json``; a test checks that every model dump validates
against the schema. Both sides use :func:`parse_line` and :func:`dump_line`, which enforce the
line limits.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

PROTOCOL_VERSION = 1
#: Longest worker → driver line (the job carries the compiled program).
MAX_INBOUND_LINE = 4 * 1024 * 1024
#: Longest driver → worker line.
MAX_OUTBOUND_LINE = 1024 * 1024
#: Characters of canonical trace JSON per ``trace_chunk``. JSON escaping can grow a character to
#: six (``\\uXXXX``), so a chunk line stays under :data:`MAX_OUTBOUND_LINE`.
TRACE_CHUNK_CHARS = 128 * 1024

ScenarioId = Annotated[str, Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
LiveValue = bool | int | float


class ProtocolError(Exception):
    """A line that breaks the protocol: too long, not JSON, unknown or invalid message."""


class _Message(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    v: Literal[1] = PROTOCOL_VERSION


class Compiler(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    version: str


class JobProgram(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    source: str = Field(min_length=1)
    sha256: Sha256
    compiler: Compiler
    files: dict[str, str] = Field(min_length=1)


class JobRuntime(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    url: str
    username: str = Field(min_length=1)
    password: str = Field(min_length=16)
    ca_pem: str = Field(min_length=1)
    image: str


class JobLive(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    sample_every_steps: int = Field(ge=1)
    chunk_ms: int = Field(ge=100)


class WatchItem(BaseModel):
    """An internal value to record for display (ADR-0019), and its place in the debug map."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=80)
    type: Literal["BOOL", "INT", "TIME"]
    array: int = Field(ge=0, le=255)
    element: int = Field(ge=0, le=65535)


class Job(_Message):
    type: Literal["job"] = "job"
    run_id: str = Field(min_length=1)
    plant: dict[str, Any]
    plant_version: Annotated[str, Field(pattern=r"^sha256:[0-9a-f]{64}$")]
    scenarios: list[ScenarioId] = Field(min_length=1)
    seed: int = Field(ge=0, le=2_147_483_647)
    program: JobProgram
    runtime: JobRuntime
    modbus_port: int = Field(ge=1024, le=65535)
    live: JobLive
    watch: list[WatchItem] = Field(default=[], max_length=512)


class Stop(_Message):
    type: Literal["stop"] = "stop"


class Ready(_Message):
    type: Literal["ready"] = "ready"
    runtime_version: str


class SignalInfo(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1)
    kind: Literal["input", "output", "state"]
    type: Literal["BOOL", "INT", "REAL"]


class ScenarioStarted(_Message):
    type: Literal["scenario_started"] = "scenario_started"
    scenario: ScenarioId
    index: int = Field(ge=0)
    total: int = Field(ge=1)
    faults: list[str]
    duration_ms: int = Field(ge=1)
    step_ms: int = Field(ge=1)
    signals: list[SignalInfo]


class SamplesChunk(_Message):
    type: Literal["samples"] = "samples"
    scenario: ScenarioId
    t_ms: list[Annotated[int, Field(ge=0)]] = Field(min_length=1)
    values: dict[str, list[LiveValue]]


class Internals(_Message):
    """Reads of the job's ``watch`` list. Display only: no verdict depends on them."""

    type: Literal["internals"] = "internals"
    scenario: ScenarioId
    t_ms: list[Annotated[int, Field(ge=0)]] = Field(min_length=1)
    values: dict[str, list[bool | int]]


class TraceChunk(_Message):
    type: Literal["trace_chunk"] = "trace_chunk"
    scenario: ScenarioId
    index: int = Field(ge=0)
    data: str = Field(min_length=1, max_length=524_288)


class TraceEnd(_Message):
    type: Literal["trace_end"] = "trace_end"
    scenario: ScenarioId
    chunks: int = Field(ge=1)
    bytes: int = Field(ge=1)
    sha256: Sha256


ErrorCode = Literal[
    "plant_mismatch",
    "runtime_unavailable",
    "build_failed",
    "build_refused",
    "plant_not_polled",
    "runtime_error",
    "internal",
]


class DriverError(_Message):
    type: Literal["error"] = "error"
    code: ErrorCode
    message: str
    scenario: ScenarioId | None


class Done(_Message):
    type: Literal["done"] = "done"


InboundMessage = Annotated[Job | Stop, Field(discriminator="type")]
OutboundMessage = Annotated[
    Ready | ScenarioStarted | SamplesChunk | Internals | TraceChunk | TraceEnd | DriverError | Done,
    Field(discriminator="type"),
]

_INBOUND: TypeAdapter[Job | Stop] = TypeAdapter(InboundMessage)
_OUTBOUND: TypeAdapter[
    Ready | ScenarioStarted | SamplesChunk | Internals | TraceChunk | TraceEnd | DriverError | Done
] = TypeAdapter(OutboundMessage)


def dump_line(message: BaseModel, *, limit: int) -> bytes:
    """One message as a ``\\n``-terminated line of ASCII JSON; refuses lines over ``limit``."""
    line = json.dumps(message.model_dump(mode="json"), separators=(",", ":")).encode("ascii")
    if len(line) + 1 > limit:
        raise ProtocolError(f"{message.__class__.__name__} line is {len(line)} bytes")
    return line + b"\n"


def _decode(line: bytes, limit: int) -> object:
    if len(line) > limit:
        raise ProtocolError(f"line of {len(line)} bytes exceeds {limit}")
    try:
        return json.loads(line)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ProtocolError(f"not JSON: {error.__class__.__name__}") from None


def parse_inbound(line: bytes) -> Job | Stop:
    try:
        return _INBOUND.validate_python(_decode(line, MAX_INBOUND_LINE))
    except ValidationError as error:
        raise ProtocolError(f"invalid message: {error.error_count()} problem(s)") from None


def parse_outbound(
    line: bytes,
) -> (
    Ready | ScenarioStarted | SamplesChunk | Internals | TraceChunk | TraceEnd | DriverError | Done
):
    try:
        return _OUTBOUND.validate_python(_decode(line, MAX_OUTBOUND_LINE))
    except ValidationError as error:
        raise ProtocolError(f"invalid message: {error.error_count()} problem(s)") from None


def chunk_text(text: str, size: int = TRACE_CHUNK_CHARS) -> list[str]:
    """Split ``text`` into pieces of at most ``size`` characters (at least one piece)."""
    return [text[i : i + size] for i in range(0, len(text), size)] or [text]
