"""Fixed-step simulation engine, fault injection and trace recording.

The engine is synchronous and knows nothing about time or the network: each :meth:`step`
advances the plant by ``step_ms`` against the outputs in the Modbus image and records one sample
(``docs/specs/trace-format.md`` §3). :class:`~aiplc_simulator.runner.ScenarioRunner` calls it in
real time against the PLC runtime; tests call it directly with a stand-in for the PLC.
"""

from __future__ import annotations

import random
from collections import defaultdict
from dataclasses import dataclass
from typing import Literal

from aiplc_simulator.components import ComponentSet, Motor, Valve
from aiplc_simulator.loader import Plant
from aiplc_simulator.modbus_slave import IoImage
from aiplc_simulator.model import (
    EstopFault,
    IoPoint,
    JammedActuatorFault,
    PlantSpec,
    PressAction,
    Scenario,
    ScenarioStart,
    SensorFailureFault,
    StuckSensorFault,
    Table,
)
from aiplc_simulator.trace import ActionEvent, FaultEvent, TraceSignal

IoValue = bool | int
MAX_BITS = 64
MAX_REGISTERS = 32
REGISTER_MAX = 32767


# Component ports whose input tag equals one of the component's state signals at every sample
# while no fault is active (trace-format.md §7). Only these give a faulted tag an
# ``actual_signal``. A motor or pump ``feedback`` lags ``running``, and a level sensor's register
# is raw while its state is in engineering units, so neither qualifies. A new pair is added here,
# to the spec table and to the mapping test together.
EXACT_PORT_STATES: dict[tuple[str, str], str] = {("level_switch", "output"): "active"}


def exact_state_bindings(spec: PlantSpec) -> dict[str, str]:
    """Input tag -> state signal (``<id>.<state>``) that equals it whenever no fault is active."""
    bindings: dict[str, str] = {}
    for component in spec.components:
        bind = getattr(component, "bind", None)
        if bind is None:
            continue
        for port, tag in bind.model_dump().items():
            state = EXACT_PORT_STATES.get((component.type, port))
            if state is not None and tag is not None:
                bindings[tag] = f"{component.id}.{state}"
    return bindings


def _steps(seconds: float, step_ms: int) -> int:
    return round(seconds * 1000 / step_ms)


@dataclass(frozen=True)
class _SetInput:
    tag: str
    value: IoValue


@dataclass(frozen=True)
class _FaultEdge:
    fault: str
    on: bool


def image_for(plant: Plant) -> IoImage:
    """A Modbus image large enough for every plant (64 bits, 32 registers per table)."""
    del plant  # every plant fits the fixed bounds of plant-format.md §12
    return IoImage.sized(bits=MAX_BITS, registers=MAX_REGISTERS)


class SimulationEngine:
    """Steps one plant through one scenario and records every sample."""

    def __init__(self, plant: Plant, scenario_id: str, image: IoImage, *, seed: int = 0) -> None:
        spec = plant.spec
        self.plant = plant
        self.scenario: Scenario = spec.scenario(scenario_id)
        self.step_ms = spec.timing.step_ms
        self.sample_count = _steps(self.scenario.duration_s, self.step_ms)
        self.image = image
        self.seed = seed
        self.index = 0
        self._io = {point.tag: point for point in spec.io}
        self._inputs = [point for point in spec.io if point.direction == "input"]
        self._outputs = [point for point in spec.io if point.direction == "output"]
        initial = self.scenario.initial or ScenarioStart()
        self.components = ComponentSet.build(
            spec.components,
            self._io,
            random.Random(seed),  # noqa: S311 - simulation noise, not security
            initial.levels_l,
        )
        self._operator: dict[str, IoValue] = {
            point.tag: initial.inputs.get(point.tag, point.rest_value)
            for point in spec.operator_inputs()
        }
        self._overrides: dict[str, IoValue] = {}
        self._schedule: defaultdict[int, list[_SetInput | _FaultEdge]] = defaultdict(list)
        self._faulted: set[str] = set()
        self._actual: dict[str, str] = {}
        self.events: list[ActionEvent | FaultEvent] = []
        self._build_schedule()
        self._names = [point.tag for point in spec.io] + [n for n, _, _ in spec.state_signals()]
        self._values: dict[str, list[IoValue | float]] = {name: [] for name in self._names}

    # --- schedule ------------------------------------------------------------------------

    def _build_schedule(self) -> None:
        for action in self.scenario.actions:
            start = _steps(action.at_s, self.step_ms)
            if isinstance(action, PressAction):
                pressed = self._io[action.press].pressed_value
                self._schedule[start].append(_SetInput(action.press, pressed))
                release = start + max(1, _steps(action.hold_s, self.step_ms))
                if release < self.sample_count:
                    self._schedule[release].append(_SetInput(action.press, not pressed))
            else:
                self._schedule[start].append(_SetInput(action.set, action.value))
        for fault_id in self.scenario.faults:
            fault = self.plant.spec.fault(fault_id)
            start = _steps(fault.at_s, self.step_ms)
            self._schedule[start].append(_FaultEdge(fault_id, on=True))
            if isinstance(fault, EstopFault):
                end = start + max(1, _steps(fault.duration_s, self.step_ms))
                if end < self.sample_count:
                    self._schedule[end].append(_FaultEdge(fault_id, on=False))
            self._faulted |= self._signals_touched(fault_id)
            if isinstance(fault, StuckSensorFault):
                actual = exact_state_bindings(self.plant.spec).get(fault.target)
                if actual is not None:
                    self._actual[fault.target] = actual

    def _signals_touched(self, fault_id: str) -> set[str]:
        fault = self.plant.spec.fault(fault_id)
        match fault:
            case StuckSensorFault() | SensorFailureFault():
                return {fault.target}
            case JammedActuatorFault():
                component = self.components.by_id[fault.target]
                states = ("position",) if isinstance(component, Valve) else ("running",)
                return {f"{fault.target}.{state}" for state in states}
            case EstopFault():
                return {self.plant.spec.estop_inputs[0].tag}

    @property
    def first_action_index(self) -> int | None:
        """Index of the first operator action, or ``None`` when the scenario has none."""
        actions = [_steps(action.at_s, self.step_ms) for action in self.scenario.actions]
        return min(actions) if actions else None

    @property
    def done(self) -> bool:
        return self.index >= self.sample_count

    # --- stepping ------------------------------------------------------------------------

    def prime(self) -> None:
        """Present the initial inputs before the PLC starts polling."""
        self.components.sense()
        self._write_inputs()

    def step(self) -> None:
        if self.done:
            raise RuntimeError("the scenario is finished")
        t_ms = self.index * self.step_ms
        for item in self._schedule.get(self.index, ()):
            if isinstance(item, _SetInput):
                self._operator[item.tag] = item.value
                self.events.append(
                    ActionEvent(t_ms=t_ms, type="action", signal=item.tag, value=item.value)
                )
            else:
                self._apply_fault(item.fault, on=item.on)
                self.events.append(
                    FaultEvent(
                        t_ms=t_ms, type="fault_on" if item.on else "fault_off", fault=item.fault
                    )
                )
        outputs = self._read_outputs()
        self.components.step(self.step_ms / 1000, outputs)
        inputs = self._write_inputs()
        self._record(inputs, outputs)
        self.index += 1

    def _apply_fault(self, fault_id: str, *, on: bool) -> None:
        fault = self.plant.spec.fault(fault_id)
        match fault:
            case StuckSensorFault():
                self._overrides[fault.target] = fault.value
            case SensorFailureFault():
                scale = self._io[fault.target].scale
                low, high = (scale.raw_min, scale.raw_max) if scale else (0, REGISTER_MAX)
                self._overrides[fault.target] = low if fault.reads == "low" else high
            case JammedActuatorFault():
                component = self.components.by_id[fault.target]
                if isinstance(component, Motor | Valve):
                    component.jammed = True
            case EstopFault():
                estop = self.plant.spec.estop_inputs[0]
                if on:
                    self._overrides[estop.tag] = estop.pressed_value
                else:
                    self._overrides.pop(estop.tag, None)

    def _read_outputs(self) -> dict[str, IoValue]:
        values: dict[str, IoValue] = {}
        for point in self._outputs:
            if point.table is Table.COILS:
                values[point.tag] = self.image.coils[point.address]
            else:
                values[point.tag] = self.image.holding_registers[point.address]
        return values

    def _write_inputs(self) -> dict[str, IoValue]:
        drives = self.components.drives()
        values: dict[str, IoValue] = {}
        for point in self._inputs:
            value = self._overrides.get(
                point.tag, self._operator.get(point.tag, drives.get(point.tag, False))
            )
            values[point.tag] = self._write(point, value)
        return values

    def _write(self, point: IoPoint, value: IoValue) -> IoValue:
        if point.table is Table.DISCRETE_INPUTS:
            flag = bool(value)
            self.image.discrete_inputs[point.address] = flag
            return flag
        register = max(0, min(REGISTER_MAX, int(value)))
        self.image.input_registers[point.address] = register
        return register

    def _record(self, inputs: dict[str, IoValue], outputs: dict[str, IoValue]) -> None:
        states = self.components.states()
        for name in self._names:
            if name in inputs:
                self._values[name].append(inputs[name])
            elif name in outputs:
                self._values[name].append(outputs[name])
            else:
                value = states[name]
                self._values[name].append(value if isinstance(value, bool) else round(value, 4))

    # --- results -------------------------------------------------------------------------

    def signals(self) -> list[TraceSignal]:
        operator = {point.tag for point in self.plant.spec.operator_inputs()}
        signals: list[TraceSignal] = []
        for point in self.plant.spec.io:
            source: Literal["operator", "plant", "plc"]
            if point.direction == "output":
                source = "plc"
            else:
                source = "operator" if point.tag in operator else "plant"
            signals.append(
                TraceSignal(
                    name=point.tag,
                    kind=point.direction,
                    type=point.type,
                    source=source,
                    iec_location=point.iec_location,
                    unit=point.unit,
                    faulted=point.tag in self._faulted,
                    actual_signal=self._actual.get(point.tag),
                    values=list(self._values[point.tag]),
                )
            )
        for name, kind, unit in self.plant.spec.state_signals():
            signals.append(
                TraceSignal(
                    name=name,
                    kind="state",
                    type=kind,
                    source="plant",
                    iec_location=None,
                    unit=unit,
                    faulted=name in self._faulted,
                    values=list(self._values[name]),
                )
            )
        return signals

    def t_ms(self) -> list[int]:
        return [index * self.step_ms for index in range(self.index)]

    def last_sample(self) -> dict[str, IoValue | float]:
        """The most recent sample of every signal, by name (live views; not for judging)."""
        if self.index == 0:
            return {}
        return {name: values[-1] for name, values in self._values.items()}

    def signal_names(self) -> list[str]:
        """Signal names in trace order (I/O tags, then component states)."""
        return list(self._names)


def signal_header(plant: Plant, scenario_id: str) -> list[dict[str, object]]:
    """The scenario's trace signals without values, in trace order (run-events.md section 4).

    Built by the same engine that writes the stored trace, so a live view's rows, addresses,
    units, fault marks and "should have read" names equal the stored trace's.
    """
    engine = SimulationEngine(plant, scenario_id, IoImage())
    return [signal.model_dump(mode="json", exclude={"values"}) for signal in engine.signals()]
