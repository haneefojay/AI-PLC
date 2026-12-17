"""Judge a recorded run: plant assertions, then the fixed safety rules, then the outcome."""

from __future__ import annotations

from aiplc_simulator import __version__
from aiplc_simulator.assertions import Outcome, Samples, evaluate, render
from aiplc_simulator.engine import SimulationEngine
from aiplc_simulator.loader import Plant
from aiplc_simulator.safety import estop_budget_ms, rules_for
from aiplc_simulator.trace import (
    AssertionResult,
    Provenance,
    RuntimeIdentity,
    ToolIdentity,
    Trace,
    TraceFailure,
    TracePlant,
    TraceStats,
    TraceTiming,
)


def _result(
    assertion_id: str, *, fixed: bool, text: str, expression: str, outcome: Outcome
) -> AssertionResult:
    return AssertionResult(
        id=assertion_id,
        fixed=fixed,
        text=text,
        expression=expression,
        status=outcome.status,
        checks=outcome.checks,
        failures=[
            TraceFailure(start_ms=f.start_ms, end_ms=f.end_ms, message=f.message)
            for f in outcome.failures
        ],
    )


def judge(plant: Plant, scenario_id: str, samples: Samples) -> list[AssertionResult]:
    """Every assertion that applies to the scenario, plant assertions first, then safety rules.

    Safety rules come from :func:`aiplc_simulator.safety.rules_for` on every call; there is no
    parameter that skips them.
    """
    spec = plant.spec
    scenario = spec.scenario(scenario_id)
    results: list[AssertionResult] = []
    for assertion in spec.assertions:
        if not assertion.applies_to(scenario_id):
            continue
        tree = plant.assertions[assertion.id]
        results.append(
            _result(
                assertion.id,
                fixed=False,
                text=assertion.text,
                expression=render(tree),
                outcome=evaluate(tree, samples),
            )
        )
    for rule in rules_for(spec, scenario):
        results.append(
            _result(
                rule.id,
                fixed=True,
                text=rule.text,
                expression=rule.expression,
                outcome=evaluate(rule.assertion, samples),
            )
        )
    return results


def build_trace(
    engine: SimulationEngine,
    *,
    program_sha256: str,
    compiler: ToolIdentity,
    runtime: RuntimeIdentity,
    modbus_requests: int,
    late_steps: int,
) -> Trace:
    """Assemble ``trace.v1`` from a finished engine and judge it."""
    plant = engine.plant
    spec = plant.spec
    t_ms = engine.t_ms()
    signals = engine.signals()
    samples = Samples(
        values={signal.name: signal.values for signal in signals},
        count=len(t_ms),
        step_ms=engine.step_ms,
    )
    results = judge(plant, engine.scenario.id, samples)
    return Trace(
        plant=TracePlant(id=spec.id, version=plant.version),
        scenario=engine.scenario.id,
        faults=list(engine.scenario.faults),
        step_ms=engine.step_ms,
        duration_ms=len(t_ms) * engine.step_ms,
        t_ms=t_ms,
        signals=signals,
        events=list(engine.events),
        assertions=results,
        outcome="passed" if all(r.status == "passed" for r in results) else "failed",
        provenance=Provenance(
            plant_version=plant.version,
            program_sha256=program_sha256,
            compiler=compiler,
            runtime=runtime,
            simulator_version=__version__,
            seed=engine.seed,
            timing=TraceTiming(
                step_ms=spec.timing.step_ms,
                scan_ms=spec.timing.scan_ms,
                poll_ms=spec.timing.poll_ms,
                estop_budget_ms=estop_budget_ms(spec.timing),
            ),
        ),
        stats=TraceStats(modbus_requests=modbus_requests, late_steps=late_steps, scan_count=None),
    )
