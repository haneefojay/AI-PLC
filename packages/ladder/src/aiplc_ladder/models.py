"""The ladder model (``ladder.v1``, ``docs/specs/ladder-model.md`` section 1).

These classes check the *shape* of a model: types, ranges, unknown fields and list limits. What the
names mean (declared, right type, written once) is checked by :mod:`aiplc_ladder.validator`.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

MAX_RUNGS = 200
MAX_TIMES = 64
MAX_PRESET_MS = 86_400_000
INT_MIN = -32_768
INT_MAX = 32_767

Name = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{0,31}$")]
LowerName = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,31}$")]
BoolRef = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{0,31}(\.Q)?$")]
IntRef = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{0,31}(\.CV)?$")]
ComparedRef = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{0,31}(\.(CV|ET))?$")]
# Any text but NUL, which the database cannot store.
Description = Annotated[str, StringConstraints(min_length=1, max_length=200, pattern=r"^[^\x00]*$")]
IntValue = Annotated[int, Field(ge=INT_MIN, le=INT_MAX)]
TimeValue = Annotated[int, Field(ge=1, le=MAX_PRESET_MS)]
CounterPreset = Annotated[int, Field(ge=1, le=INT_MAX)]
IoType = Literal["BOOL", "INT"]


class LadderElement(BaseModel):
    model_config = ConfigDict(
        extra="forbid", strict=True, frozen=True, populate_by_name=True, serialize_by_alias=True
    )


class LadderIoPoint(LadderElement):
    tag: Name
    type: IoType
    direction: Literal["input", "output"]
    address: int = Field(ge=0, le=63)
    output_class: Literal["actuator", "indicator"] | None = Field(
        default=None,
        alias="class",
        description="Outputs only. Omitted or null on an output means actuator.",
    )
    description: Description | None = None

    @property
    def is_actuator(self) -> bool:
        return self.direction == "output" and self.output_class != "indicator"

    @property
    def location(self) -> str:
        area = "I" if self.direction == "input" else "Q"
        if self.type == "BOOL":
            return f"%{area}X{self.address // 8}.{self.address % 8}"
        return f"%{area}W{self.address}"


class LadderVariable(LadderElement):
    name: Name
    type: IoType
    initial: bool | IntValue | None = None
    description: Description | None = None


class LadderTime(LadderElement):
    """A named process time: one constant that timers and comparisons with an ``ET`` can use."""

    name: Name
    value_ms: TimeValue
    description: Description | None = None


class Contact(LadderElement):
    """Normally open (``no``) or normally closed (``nc``)."""

    type: Literal["no", "nc"]
    tag: BoolRef


class Compare(LadderElement):
    type: Literal["compare"]
    op: Literal["=", "<>", "<", "<=", ">", ">="]
    left: ComparedRef
    right: IntRef | Annotated[int, Field(ge=INT_MIN, le=MAX_PRESET_MS)] = Field(
        description="An INT name or number, or for a timer's ET milliseconds or a named time."
    )


class Series(LadderElement):
    type: Literal["series"]
    items: list[Logic] = Field(min_length=1, max_length=32)


class Parallel(LadderElement):
    type: Literal["parallel"]
    items: list[Logic] = Field(min_length=1, max_length=32)


type Logic = Annotated[Contact | Compare | Series | Parallel, Field(discriminator="type")]


class Timer(LadderElement):
    type: Literal["ton", "tof", "tp"]
    name: Name
    preset_ms: TimeValue | Name = Field(description="Milliseconds, or the name of a time.")


class UpCounter(LadderElement):
    type: Literal["ctu"]
    name: Name
    preset: CounterPreset
    reset: Logic


class DownCounter(LadderElement):
    type: Literal["ctd"]
    name: Name
    preset: CounterPreset
    load: Logic


type Block = Annotated[Timer | UpCounter | DownCounter, Field(discriminator="type")]


class Coil(LadderElement):
    """A normal (``coil``), ``set`` or ``reset`` coil."""

    type: Literal["coil", "set", "reset"]
    tag: Name


class Move(LadderElement):
    type: Literal["move"]
    value: IntRef | IntValue
    tag: Name


type Output = Annotated[Coil | Move, Field(discriminator="type")]


class LogicRung(LadderElement):
    id: LowerName
    kind: Literal["logic"]
    comment: Description
    logic: Logic | None = Field(
        default=None, description="Null only when every output of the rung is a move."
    )
    block: Block | None = None
    outputs: list[Output] = Field(default=[], max_length=16)


class StRung(LadderElement):
    """An ST block: analog scaling and maths only (ADR-0005)."""

    id: LowerName
    kind: Literal["st"]
    comment: Description
    st: str = Field(min_length=1, max_length=2000)


type Rung = Annotated[LogicRung | StRung, Field(discriminator="kind")]


class LadderModel(LadderElement):
    version: Literal[1]
    name: LowerName
    io: list[LadderIoPoint] = Field(min_length=1, max_length=192)
    variables: list[LadderVariable] = Field(max_length=128)
    times: list[LadderTime] = Field(
        default=[], max_length=MAX_TIMES, description="Named process times (B9)."
    )
    rungs: list[Rung] = Field(min_length=1, max_length=MAX_RUNGS)


def blocks(model: LadderModel) -> Iterator[tuple[int, LogicRung, Block]]:
    """Every timer and counter with its rung and the rung's index."""
    for index, rung in enumerate(model.rungs):
        if isinstance(rung, LogicRung) and rung.block is not None:
            yield index, rung, rung.block


def block_members(block: Block) -> dict[str, str]:
    """The members other rungs may read, with their types."""
    if isinstance(block, Timer):
        return {"Q": "BOOL", "ET": "TIME"}
    return {"Q": "BOOL", "CV": "INT"}


def value_names(model: LadderModel) -> list[str]:
    """Every value a ladder view can show: tags, variables, and the members of its blocks."""
    names = [point.tag for point in model.io] + [variable.name for variable in model.variables]
    return names + [
        f"{b.name}.{member}" for _, _, b in blocks(model) for member in block_members(b)
    ]
