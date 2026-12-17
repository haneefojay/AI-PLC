"""Component library v1 (``docs/specs/plant-format.md`` §3).

Each component is a small, deterministic model stepped once per simulation step. Components step
in three phases: drives (motor, pump, valve), then tanks, then sensors (level switch, level
sensor). A tank therefore sees the flows of the same step, and a sensor sees that step's level.
"""

from __future__ import annotations

import random
from collections.abc import Mapping
from dataclasses import dataclass, field

from aiplc_simulator.model import (
    ComponentSpec,
    IoPoint,
    LevelSensorSpec,
    LevelSwitchSpec,
    MotorSpec,
    PumpSpec,
    Scale,
    TankSpec,
    ValveSpec,
)

StateValue = bool | float


@dataclass
class Tank:
    id: str
    capacity_l: float
    level_l: float
    overflow: bool = False
    _inflow_l: float = 0.0
    _requests: dict[str, float] = field(default_factory=dict[str, float])
    delivered: dict[str, float] = field(default_factory=dict[str, float])

    def add_inflow(self, litres: float) -> None:
        self._inflow_l += litres

    def request_outflow(self, consumer: str, litres: float) -> None:
        self._requests[consumer] = litres

    def step(self, dt: float) -> None:
        available = self.level_l + self._inflow_l
        requested = sum(self._requests.values())
        factor = 1.0 if requested <= available or requested == 0 else available / requested
        self.delivered = {key: litres * factor for key, litres in self._requests.items()}
        outflow = sum(self.delivered.values())
        raw_level = available - outflow
        self.level_l = min(self.capacity_l, max(0.0, raw_level))
        self.overflow = raw_level > self.capacity_l and self._inflow_l > outflow
        self._inflow_l = 0.0
        self._requests = {}

    @property
    def level_pct(self) -> float:
        return 100.0 * self.level_l / self.capacity_l

    def states(self) -> dict[str, StateValue]:
        return {"level_l": self.level_l, "level_pct": self.level_pct, "overflow": self.overflow}


@dataclass
class Motor:
    """Motor (or the drive half of a pump): runs on command, confirms after a delay."""

    id: str
    command: str
    feedback: str | None
    feedback_delay_s: float
    running: bool = False
    jammed: bool = False
    _running_for: float = 0.0

    def step_drive(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        if not self.jammed:
            self.running = bool(outputs.get(self.command, False))
        self._running_for = self._running_for + dt if self.running else 0.0

    def drives(self) -> dict[str, bool | int]:
        if self.feedback is None:
            return {}
        # A small tolerance absorbs floating-point drift when the delay is a multiple of dt.
        return {self.feedback: self.running and self._running_for >= self.feedback_delay_s - 1e-9}

    def states(self) -> dict[str, StateValue]:
        return {"running": self.running}

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        self.step_drive(dt, outputs)


@dataclass
class Pump(Motor):
    tank: Tank | None = None
    flow_lps: float = 0.0
    _flow_lps: float = 0.0

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        self.step_drive(dt, outputs)
        if self.tank is not None:
            self.tank.request_outflow(self.id, self.flow_lps * dt if self.running else 0.0)

    def after_tanks(self, dt: float) -> None:
        delivered = self.tank.delivered.get(self.id, 0.0) if self.tank is not None else 0.0
        self._flow_lps = delivered / dt if dt > 0 else 0.0

    def states(self) -> dict[str, StateValue]:
        return {"running": self.running, "flow_lps": self._flow_lps}


@dataclass
class Valve:
    id: str
    command: str
    tank: Tank
    flow_lps: float
    travel_s: float
    position: float = 0.0
    jammed: bool = False
    _flow_lps: float = 0.0

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        if not self.jammed:
            target = 1.0 if outputs.get(self.command, False) else 0.0
            if self.travel_s <= 0:
                self.position = target
            else:
                rate = dt / self.travel_s
                delta = max(-rate, min(rate, target - self.position))
                self.position = min(1.0, max(0.0, self.position + delta))
        self._flow_lps = self.flow_lps * self.position
        self.tank.add_inflow(self._flow_lps * dt)

    def drives(self) -> dict[str, bool | int]:
        return {}

    def states(self) -> dict[str, StateValue]:
        return {"position": self.position, "flow_lps": self._flow_lps}


@dataclass
class LevelSwitch:
    id: str
    output: str
    tank: Tank
    at_pct: float
    true_when: str
    active: bool = False

    def sense(self) -> None:
        level = self.tank.level_pct
        self.active = level >= self.at_pct if self.true_when == "above" else level <= self.at_pct

    def drives(self) -> dict[str, bool | int]:
        return {self.output: self.active}

    def states(self) -> dict[str, StateValue]:
        return {"active": self.active}


@dataclass
class LevelSensor:
    id: str
    output: str
    tank: Tank
    scale: Scale
    noise_pct: float
    rng: random.Random
    reading_pct: float = 0.0

    def sense(self) -> None:
        noise = self.rng.uniform(-self.noise_pct, self.noise_pct) if self.noise_pct else 0.0
        self.reading_pct = min(100.0, max(0.0, self.tank.level_pct + noise))

    def drives(self) -> dict[str, bool | int]:
        return {self.output: self.scale.to_raw(self.reading_pct)}

    def states(self) -> dict[str, StateValue]:
        return {"reading_pct": self.reading_pct}


Drive = Motor | Pump | Valve
Sensor = LevelSwitch | LevelSensor
Component = Drive | Tank | Sensor


@dataclass
class ComponentSet:
    """The live components of one plant, in the order the definition lists them."""

    by_id: dict[str, Component]

    @classmethod
    def build(
        cls, specs: tuple[ComponentSpec, ...], io: Mapping[str, IoPoint], rng: random.Random
    ) -> ComponentSet:
        tanks = {
            spec.id: Tank(spec.id, spec.params.capacity_l, spec.params.initial_l)
            for spec in specs
            if isinstance(spec, TankSpec)
        }
        by_id: dict[str, Component] = {}
        for spec in specs:
            match spec:
                case TankSpec():
                    by_id[spec.id] = tanks[spec.id]
                case PumpSpec():
                    by_id[spec.id] = Pump(
                        spec.id,
                        spec.bind.command,
                        spec.bind.feedback,
                        spec.params.feedback_delay_s,
                        tank=tanks[spec.params.tank],
                        flow_lps=spec.params.flow_lps,
                    )
                case MotorSpec():
                    by_id[spec.id] = Motor(
                        spec.id, spec.bind.command, spec.bind.feedback, spec.params.feedback_delay_s
                    )
                case ValveSpec():
                    by_id[spec.id] = Valve(
                        spec.id,
                        spec.bind.command,
                        tanks[spec.params.tank],
                        spec.params.flow_lps,
                        spec.params.travel_s,
                    )
                case LevelSwitchSpec():
                    by_id[spec.id] = LevelSwitch(
                        spec.id,
                        spec.bind.output,
                        tanks[spec.params.tank],
                        spec.params.at_pct,
                        spec.params.true_when,
                    )
                case LevelSensorSpec():
                    scale = io[spec.bind.output].scale
                    if scale is None:  # the loader rejects this; guard for direct callers
                        raise ValueError(f"{spec.bind.output} needs a scale")
                    by_id[spec.id] = LevelSensor(
                        spec.id,
                        spec.bind.output,
                        tanks[spec.params.tank],
                        scale,
                        spec.params.noise_pct,
                        rng,
                    )
        return cls(by_id)

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        components = list(self.by_id.values())
        for component in components:
            if isinstance(component, Motor | Valve):  # Pump is a Motor
                component.step(dt, outputs)
        for component in components:
            if isinstance(component, Tank):
                component.step(dt)
        for component in components:
            if isinstance(component, Pump):
                component.after_tanks(dt)
            elif isinstance(component, LevelSwitch | LevelSensor):
                component.sense()

    def drives(self) -> dict[str, bool | int]:
        """Values of the plant inputs the components drive."""
        values: dict[str, bool | int] = {}
        for component in self.by_id.values():
            if not isinstance(component, Tank):
                values.update(component.drives())
        return values

    def states(self) -> dict[str, StateValue]:
        """Every state signal as ``<id>.<state>``."""
        return {
            f"{component_id}.{name}": value
            for component_id, component in self.by_id.items()
            for name, value in component.states().items()
        }

    def sense_initial(self) -> None:
        """Let sensors read the initial tank levels before the first step."""
        for component in self.by_id.values():
            if isinstance(component, LevelSwitch | LevelSensor):
                component.sense()
