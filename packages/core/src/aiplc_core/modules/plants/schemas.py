"""Response bodies of ``plants.v1``.

Class names are the OpenAPI component names: renaming one changes the published contract.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from aiplc_simulator.model import PlantSpec, ScenarioStart


class ScenarioSummary(BaseModel):
    id: str
    description: str
    duration_s: float
    initial: ScenarioStart | None = Field(
        default=None, description="Where it starts, when that is not the plant's rest state."
    )


class PlantSummary(BaseModel):
    id: str = Field(examples=["tank-fill-drain"])
    name: str
    description: str
    version: str = Field(description="The definition's content hash, `sha256:` + 64 hex digits.")
    rig_time_of: str | None = Field(
        description="The plant this one repeats with real process times; null for any other."
    )
    io_count: int = Field(ge=0, description="Entries in the I/O map.")
    scenarios: list[ScenarioSummary]


class PlantList(BaseModel):
    items: list[PlantSummary]
    next_cursor: str | None = Field(
        default=None, description="Always null: the catalogue fits in one page."
    )


class SafetyRuleExpression(BaseModel):
    scenario: str
    expression: str = Field(description="The rule as evaluated in that scenario.")


class AppliedSafetyRule(BaseModel):
    id: str = Field(examples=["SR-ESTOP"])
    text: str
    fixed: Literal[True] = Field(
        default=True, description="Applied in code to every run; no API can remove or edit it."
    )
    expressions: list[SafetyRuleExpression]


class PlantDetail(BaseModel):
    version: str = Field(description="The definition's content hash; also sent as the ETag.")
    definition: PlantSpec = Field(description="The `plants.v1` definition, as validated.")
    safety_rules: list[AppliedSafetyRule]
