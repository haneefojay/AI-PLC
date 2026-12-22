"""Request and response bodies of ``ladder.v1`` (docs/specs/ladder-model.md section 5).

The model itself is ``aiplc_ladder.LadderModel``, so the published contract, the validator and the
compiler read the same classes.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from aiplc_core.modules.ladder.service import read_model
from aiplc_ladder import LadderIoPoint, LadderModel

LadderBody = Annotated[LadderModel, BeforeValidator(read_model)]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ConfirmedIoPoint(BaseModel):
    """A point of ``io-spec.v1`` or ``plants.v1``. Fields that a ladder does not use are ignored."""

    tag: str = Field(max_length=64)
    type: Literal["BOOL", "INT"]
    direction: Literal["input", "output"]
    address: int
    output_class: Literal["actuator", "indicator"] | None = Field(default=None, alias="class")

    def to_ladder(self) -> LadderIoPoint:
        # Only compared with the model's points, which are checked themselves.
        return LadderIoPoint.model_construct(
            tag=self.tag,
            type=self.type,
            direction=self.direction,
            address=self.address,
            output_class=self.output_class,
        )


class LadderValidateRequest(_In):
    ladder: LadderBody
    io: list[ConfirmedIoPoint] | None = Field(
        default=None,
        max_length=192,
        description="The confirmed I/O map, to check that the ladder uses exactly these points.",
    )


class LadderCompileRequest(_In):
    ladder: LadderBody


class LadderProblem(BaseModel):
    code: str = Field(description="A stable code of ladder.v1 section 3.")
    message: str
    rung: str | None = Field(description="The rung's id, or null when it is not about one rung.")
    path: str = Field(examples=["rungs[2].logic.items[0].tag"])


class LadderValidation(BaseModel):
    valid: bool
    problems: list[LadderProblem]


class RungLinesOut(BaseModel):
    """The ST lines of one rung, from 1, inclusive."""

    rung: str
    start_line: int
    end_line: int


class LadderCompilation(BaseModel):
    source: str = Field(description="Structured Text, as it would be saved and run.")
    sha256: str
    size_bytes: int
    source_map: list[RungLinesOut]
