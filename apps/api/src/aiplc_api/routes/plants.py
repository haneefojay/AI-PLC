"""``plants.v1`` and ``trace.v1``: the reference plant catalogue and golden traces.

Contract: docs/specs/plants.md. The router stays thin: plants are loaded and checked by
``aiplc_simulator.registry``; the fixed safety rules come from ``aiplc_simulator.safety`` and are
reported here, never accepted.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import BaseModel, Field

from aiplc_core.kernel.http.errors import ErrorResponse
from aiplc_core.modules.plants import simulator_errors
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import PlantSpec
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.safety import rules_for
from aiplc_simulator.trace import Trace

router = APIRouter(prefix="/v1/plants", tags=["plants"])

NOT_FOUND: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorResponse, "description": "No such plant, scenario or reference trace"}
}


class ScenarioSummary(BaseModel):
    id: str
    description: str
    duration_s: float


class PlantSummary(BaseModel):
    id: str = Field(examples=["tank-fill-drain"])
    name: str
    description: str
    version: str = Field(description="The definition's content hash, `sha256:` + 64 hex digits.")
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


def get_plant_registry(request: Request) -> PlantRegistry:
    registry: PlantRegistry = request.app.state.plant_registry
    return registry


RegistryDep = Annotated[PlantRegistry, Depends(get_plant_registry)]


def _summary(plant: Plant) -> PlantSummary:
    spec = plant.spec
    return PlantSummary(
        id=spec.id,
        name=spec.name,
        description=spec.description,
        version=plant.version,
        io_count=len(spec.io),
        scenarios=[
            ScenarioSummary(id=s.id, description=s.description, duration_s=s.duration_s)
            for s in spec.scenarios
        ],
    )


def applied_safety_rules(plant: Plant) -> list[AppliedSafetyRule]:
    """Every fixed rule, in the order runs report them, with its expression per scenario."""
    rules: dict[str, AppliedSafetyRule] = {}
    for scenario in plant.spec.scenarios:
        for rule in rules_for(plant.spec, scenario):
            entry = rules.setdefault(
                rule.id, AppliedSafetyRule(id=rule.id, text=rule.text, expressions=[])
            )
            entry.expressions.append(
                SafetyRuleExpression(scenario=scenario.id, expression=rule.expression)
            )
    return list(rules.values())


@router.get("")
def list_plants(registry: RegistryDep) -> PlantList:
    """The reference plant catalogue."""
    with simulator_errors():
        plants = registry.plants()
    return PlantList(items=[_summary(plant) for plant in plants])


@router.get(
    "/{plant_id}",
    response_model=PlantDetail,
    responses={**NOT_FOUND, 304: {"description": "Not modified (If-None-Match matched)"}},
)
def get_plant(
    plant_id: str,
    registry: RegistryDep,
    response: Response,
    if_none_match: Annotated[str | None, Header()] = None,
) -> PlantDetail | Response:
    """The full definition with the fixed safety rules applied to it.

    The ETag is the version hash: a client holding that version gets 304.
    """
    with simulator_errors():
        plant = registry.get(plant_id)
    etag = f'"{plant.version}"'
    if if_none_match is not None and etag in {tag.strip() for tag in if_none_match.split(",")}:
        return Response(status_code=304, headers={"ETag": etag})
    response.headers["ETag"] = etag
    return PlantDetail(
        version=plant.version, definition=plant.spec, safety_rules=applied_safety_rules(plant)
    )


@router.get("/{plant_id}/reference-trace", responses=NOT_FOUND)
def get_reference_trace(
    plant_id: str,
    registry: RegistryDep,
    scenario: Annotated[str, Query(description="A scenario id of the plant.")],
) -> Trace:
    """The golden program's committed trace for one scenario (`trace.v1`)."""
    with simulator_errors():
        return registry.reference_trace(plant_id, scenario)
