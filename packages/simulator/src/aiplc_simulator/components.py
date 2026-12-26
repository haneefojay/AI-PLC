"""Component library v1 (``docs/specs/plant-format.md`` §3).

Each component is a small, deterministic model stepped once per simulation step. Components step
in three phases: drives (motor, pump, valve, air pump), then tanks, then sensors (level switch,
level sensor, turbidity sensor). A tank therefore sees the flows of the same step, and a sensor
sees that step's level. The tank phase has two halves, first what every tank gives and then what
arrives, so transfers between tanks do not depend on the order the definition lists them in.
"""

from __future__ import annotations

import math
import random
from collections.abc import Mapping
from dataclasses import dataclass, field

from aiplc_simulator.model import (
    AirPumpSpec,
    ComponentSpec,
    ConveyorSpec,
    CounterSpec,
    HeaterSpec,
    IoPoint,
    LevelSensorSpec,
    LevelSwitchSpec,
    MotorSpec,
    PumpSpec,
    Scale,
    SettlingTankSpec,
    TankSpec,
    TurbiditySensorSpec,
    ValveSpec,
)

StateValue = bool | float
# The consumer name of a tank's own draw-off; component ids are upper case, so none can clash.
DRAW_OFF = "draw-off"


@dataclass
class Tank:
    id: str
    capacity_l: float
    level_l: float
    inflow_lps: float = 0.0
    outflow_lps: float = 0.0
    overflow: bool = False
    _inflow_l: float = 0.0
    _outflow_l: float = 0.0
    _requests: dict[str, float] = field(default_factory=dict[str, float])
    delivered: dict[str, float] = field(default_factory=dict[str, float])

    def add_inflow(self, litres: float) -> None:
        self._inflow_l += litres

    def request_outflow(self, consumer: str, litres: float) -> None:
        self._requests[consumer] = litres

    def give(self, dt: float) -> None:
        """First half of the tank phase: share what the tank holds between its consumers."""
        if self.inflow_lps:
            room = max(0.0, self.capacity_l - self.level_l - self._inflow_l)
            self._inflow_l += min(self.inflow_lps * dt, room)
        if self.outflow_lps:
            self._requests[DRAW_OFF] = self.outflow_lps * dt
        available = self.level_l + self._inflow_l
        requested = sum(self._requests.values())
        factor = 1.0 if requested <= available or requested == 0 else available / requested
        self.delivered = {key: litres * factor for key, litres in self._requests.items()}
        self._outflow_l = sum(self.delivered.values())
        self._requests = {}

    def settle(self, dt: float) -> None:
        """Second half: transfers have arrived, so the level is known."""
        del dt  # a plain tank's level depends on litres only
        raw_level = self.level_l + self._inflow_l - self._outflow_l
        self.level_l = min(self.capacity_l, max(0.0, raw_level))
        self.overflow = raw_level > self.capacity_l and self._inflow_l > self._outflow_l
        self._inflow_l = 0.0

    @property
    def level_pct(self) -> float:
        return 100.0 * self.level_l / self.capacity_l

    def states(self) -> dict[str, StateValue]:
        return {"level_l": self.level_l, "level_pct": self.level_pct, "overflow": self.overflow}


@dataclass
class SettlingTank(Tank):
    """A tank whose solids are stirred up by inflow and air, and settle in still water."""

    mixed_ntu: float = 0.0
    clear_ntu: float = 0.0
    settle_tau_s: float = 1.0
    mix_tau_s: float = 1.0
    turbidity_ntu: float = 0.0
    _aerated: bool = False

    def aerate(self) -> None:
        self._aerated = True

    def settle(self, dt: float) -> None:
        stirred = self._aerated or self._inflow_l > 0
        target, tau = (
            (self.mixed_ntu, self.mix_tau_s) if stirred else (self.clear_ntu, self.settle_tau_s)
        )
        self.turbidity_ntu += (target - self.turbidity_ntu) * (1 - math.exp(-dt / tau))
        self._aerated = False
        super().settle(dt)

    def states(self) -> dict[str, StateValue]:
        return {**super().states(), "turbidity_ntu": self.turbidity_ntu}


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
class SensorDrive(Motor):
    """A drive with a single measured process variable."""

    sensor: str = ""
    variable: str = ""
    value: float = 0.0
    period_s: float = 2.0
    rate_per_s: float = 1.0
    scale: Scale | None = None

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        was_on = self.running
        self.step_drive(dt, outputs)
        if self.scale is not None:
            delta = self.rate_per_s * dt * (1 if self.running else -1)
            self.value = max(self.scale.eng_min, min(self.value + delta, self.scale.eng_max))
        elif self.variable == "position":
            if self.running:
                self.value = round(self.value + dt / self.period_s, 12) % 1
        elif self.running and not was_on:
            self.value = min(32767, self.value + 1)

    def drives(self) -> dict[str, bool | int]:
        if self.scale is not None:
            return {self.sensor: self.scale.to_raw(self.value)}
        if self.variable == "position":
            return {self.sensor: self.value >= 0.5}
        return {self.sensor: int(self.value)}

    def states(self) -> dict[str, StateValue]:
        return {"running": self.running, self.variable: self.value}


@dataclass
class Pump(Motor):
    tank: Tank | None = None
    into: Tank | None = None
    flow_lps: float = 0.0
    _flow_lps: float = 0.0

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        self.step_drive(dt, outputs)
        if self.tank is not None:
            self.tank.request_outflow(self.id, self.flow_lps * dt if self.running else 0.0)

    def deliver(self, dt: float) -> None:
        """The source has given its share: record the flow and pass it on."""
        delivered = self.tank.delivered.get(self.id, 0.0) if self.tank is not None else 0.0
        self._flow_lps = delivered / dt if dt > 0 else 0.0
        if self.into is not None:
            self.into.add_inflow(delivered)

    def states(self) -> dict[str, StateValue]:
        return {"running": self.running, "flow_lps": self._flow_lps}


@dataclass
class AirPump(Motor):
    tank: SettlingTank | None = None

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        self.step_drive(dt, outputs)
        if self.running and self.tank is not None:
            self.tank.aerate()


@dataclass
class Valve:
    """Feeds ``tank`` or drains ``source``; the definition sets exactly one of them."""

    id: str
    command: str
    tank: Tank | None
    source: Tank | None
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
        if self.source is not None:
            self.source.request_outflow(self.id, self._flow_lps * dt)
        elif self.tank is not None:
            self.tank.add_inflow(self._flow_lps * dt)

    def deliver(self, dt: float) -> None:
        if self.source is not None:
            self._flow_lps = self.source.delivered.get(self.id, 0.0) / dt if dt > 0 else 0.0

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
    hysteresis_pct: float = 0.0
    active: bool = False

    def sense(self) -> None:
        level = self.tank.level_pct
        band = self.hysteresis_pct if self.active else 0.0
        if self.true_when == "above":
            self.active = level >= self.at_pct - band
        else:
            self.active = level <= self.at_pct + band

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


@dataclass
class TurbiditySensor:
    id: str
    output: str
    tank: SettlingTank
    scale: Scale
    noise_ntu: float
    rng: random.Random
    reading_ntu: float = 0.0

    def sense(self) -> None:
        noise = self.rng.uniform(-self.noise_ntu, self.noise_ntu) if self.noise_ntu else 0.0
        self.reading_ntu = max(0.0, self.tank.turbidity_ntu + noise)

    def drives(self) -> dict[str, bool | int]:
        return {self.output: self.scale.to_raw(self.reading_ntu)}

    def states(self) -> dict[str, StateValue]:
        return {"reading_ntu": self.reading_ntu}


Drive = Motor | Pump | AirPump | Valve
Sensor = LevelSwitch | LevelSensor | TurbiditySensor
Component = Drive | Tank | Sensor


@dataclass
class ComponentSet:
    """The live components of one plant, in the order the definition lists them."""

    by_id: dict[str, Component]

    @classmethod
    def build(
        cls,
        specs: tuple[ComponentSpec, ...],
        io: Mapping[str, IoPoint],
        rng: random.Random,
        levels_l: Mapping[str, float] | None = None,
    ) -> ComponentSet:
        """``levels_l`` replaces the starting litres of the tanks it names (one scenario's)."""
        start = levels_l or {}
        settling = {
            spec.id: _settling_tank(spec, start.get(spec.id, spec.params.initial_l))
            for spec in specs
            if isinstance(spec, SettlingTankSpec)
        }
        tanks: dict[str, Tank] = {
            spec.id: Tank(
                spec.id,
                spec.params.capacity_l,
                start.get(spec.id, spec.params.initial_l),
                spec.params.inflow_lps,
                spec.params.outflow_lps,
            )
            for spec in specs
            if isinstance(spec, TankSpec)
        }
        tanks.update(settling)

        def scale_of(tag: str) -> Scale:
            scale = io[tag].scale
            if scale is None:  # the loader rejects this; guard for direct callers
                raise ValueError(f"{tag} needs a scale")
            return scale

        by_id: dict[str, Component] = {}
        for spec in specs:
            match spec:
                case TankSpec() | SettlingTankSpec():
                    by_id[spec.id] = tanks[spec.id]
                case PumpSpec():
                    by_id[spec.id] = Pump(
                        spec.id,
                        spec.bind.command,
                        spec.bind.feedback,
                        spec.params.feedback_delay_s,
                        tank=tanks[spec.params.tank],
                        into=tanks[spec.params.into] if spec.params.into else None,
                        flow_lps=spec.params.flow_lps,
                    )
                case AirPumpSpec():
                    by_id[spec.id] = AirPump(
                        spec.id,
                        spec.bind.command,
                        spec.bind.feedback,
                        spec.params.feedback_delay_s,
                        tank=settling[spec.params.tank],
                    )
                case ConveyorSpec() | HeaterSpec() | CounterSpec():
                    drive = SensorDrive(
                        spec.id, spec.bind.command, None, 0, sensor=spec.bind.feedback
                    )
                    if isinstance(spec, ConveyorSpec):
                        drive.variable = "position"
                        drive.period_s = spec.params.period_s
                    elif isinstance(spec, HeaterSpec):
                        drive.variable = "temperature"
                        drive.scale = scale_of(spec.bind.feedback)
                        drive.value = drive.scale.eng_min
                        drive.rate_per_s = spec.params.rate_per_s
                    else:
                        drive.variable = "count"
                    by_id[spec.id] = drive
                case MotorSpec():
                    by_id[spec.id] = Motor(
                        spec.id, spec.bind.command, spec.bind.feedback, spec.params.feedback_delay_s
                    )
                case ValveSpec():
                    by_id[spec.id] = Valve(
                        spec.id,
                        spec.bind.command,
                        tanks[spec.params.tank] if spec.params.tank else None,
                        tanks[spec.params.from_] if spec.params.from_ else None,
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
                        spec.params.hysteresis_pct,
                    )
                case LevelSensorSpec():
                    by_id[spec.id] = LevelSensor(
                        spec.id,
                        spec.bind.output,
                        tanks[spec.params.tank],
                        scale_of(spec.bind.output),
                        spec.params.noise_pct,
                        rng,
                    )
                case TurbiditySensorSpec():
                    by_id[spec.id] = TurbiditySensor(
                        spec.id,
                        spec.bind.output,
                        settling[spec.params.tank],
                        scale_of(spec.bind.output),
                        spec.params.noise_ntu,
                        rng,
                    )
        return cls(by_id)

    def step(self, dt: float, outputs: Mapping[str, bool | int]) -> None:
        components = list(self.by_id.values())
        for component in components:
            if isinstance(component, Motor | Valve):  # Pump and AirPump are Motors
                component.step(dt, outputs)
        for component in components:
            if isinstance(component, Tank):
                component.give(dt)
        for component in components:
            if isinstance(component, Pump | Valve):
                component.deliver(dt)
        for component in components:
            if isinstance(component, Tank):
                component.settle(dt)
        self.sense()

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

    def sense(self) -> None:
        """Let every sensor read the tanks: after each step, and once before the first."""
        for component in self.by_id.values():
            if isinstance(component, Sensor):
                component.sense()


def _settling_tank(spec: SettlingTankSpec, level_l: float) -> SettlingTank:
    params = spec.params
    return SettlingTank(
        spec.id,
        params.capacity_l,
        level_l,
        params.inflow_lps,
        params.outflow_lps,
        mixed_ntu=params.mixed_ntu,
        clear_ntu=params.clear_ntu,
        settle_tau_s=params.settle_tau_s,
        mix_tau_s=params.mix_tau_s,
        turbidity_ntu=params.clear_ntu if params.initial_ntu is None else params.initial_ntu,
    )
