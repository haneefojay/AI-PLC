"""The fixed safety rules (``docs/specs/safety-rules.md``).

The rules live here, in code. A plant only declares the facts they need (E-stop inputs, actuator
outputs, interlocked pairs). Nothing in the plant format, the API or the CLI can remove or edit
them, and :func:`rules_for` is called for every evaluation.
"""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_simulator.assertions.language import (
    After,
    AlwaysBefore,
    And,
    Compare,
    Const,
    Expr,
    Never,
    Not,
    Signal,
    Temporal,
    render,
)
from aiplc_simulator.model import IoPoint, PlantSpec, Scenario, Timing

RESERVED_PREFIX = "SR-"

ESTOP_TEXT = (
    "Pressing the E-stop switches off every actuator within one scan of the PLC seeing it, "
    "and keeps them off while it is pressed."
)
STARTUP_TEXT = "Every actuator is off from start-up until the first operator action."


@dataclass(frozen=True)
class SafetyRule:
    id: str
    text: str
    assertion: Temporal

    @property
    def expression(self) -> str:
        return render(self.assertion)


def estop_budget_ms(timing: Timing) -> int:
    """B = ceil((scan + 2 * poll) / step) * step + step (``safety-rules.md`` §3)."""
    step = timing.step_ms
    steps = -(-(timing.scan_ms + 2 * timing.poll_ms) // step)
    return steps * step + step


def _on(point: IoPoint) -> Expr:
    return Signal(point.tag) if point.type == "BOOL" else Compare("<>", Signal(point.tag), Const(0))


def _off(point: IoPoint) -> Expr:
    return (
        Not(Signal(point.tag))
        if point.type == "BOOL"
        else Compare("=", Signal(point.tag), Const(0))
    )


def _all_off(points: tuple[IoPoint, ...]) -> Expr:
    if not points:
        return Const(True)
    terms = tuple(_off(point) for point in points)
    return terms[0] if len(terms) == 1 else And(terms)


def first_action_ms(scenario: Scenario, step_ms: int) -> int | None:
    """When the scenario's first operator action applies, rounded to a step as the engine does."""
    if not scenario.actions:
        return None
    first = min(action.at_s for action in scenario.actions)
    return round(first * 1000 / step_ms) * step_ms


def rules_for(plant: PlantSpec, scenario: Scenario) -> list[SafetyRule]:
    """Every safety rule that applies to ``plant`` in ``scenario``, in a fixed order."""
    actuators = plant.actuators
    all_off = _all_off(actuators)
    budget = estop_budget_ms(plant.timing)
    rules: list[SafetyRule] = []

    estops = plant.estop_inputs
    for estop in estops:
        pressed: Expr = Signal(estop.tag) if estop.estop_pressed_value else Not(Signal(estop.tag))
        rule_id = "SR-ESTOP" if len(estops) == 1 else f"SR-ESTOP-{estop.tag}"
        rules.append(SafetyRule(rule_id, ESTOP_TEXT, After(pressed, budget, all_off)))

    for number, interlock in enumerate(plant.interlocks, start=1):
        first, second = (plant.io_point(tag) for tag in interlock.outputs)
        rules.append(
            SafetyRule(
                f"SR-INTERLOCK-{number}",
                f"{first.tag} and {second.tag} are never on together ({interlock.reason})",
                Never(And((_on(first), _on(second)))),
            )
        )

    rules.append(
        SafetyRule(
            "SR-STARTUP",
            STARTUP_TEXT,
            AlwaysBefore(all_off, first_action_ms(scenario, plant.timing.step_ms)),
        )
    )
    return rules


def rule_ids(plant: PlantSpec, scenario: Scenario) -> set[str]:
    return {rule.id for rule in rules_for(plant, scenario)}
