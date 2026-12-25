"""Pydantic models of a plant definition (``plant.v1``).

They mirror ``schemas/plant.schema.json``, which stays the source of truth: the loader validates
a document against the schema first and only then builds these models. Meaning of every field:
``docs/specs/plant-format.md``.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class Table(StrEnum):
    """The four Modbus tables (ADR-0004)."""

    DISCRETE_INPUTS = "discrete_inputs"
    COILS = "coils"
    INPUT_REGISTERS = "input_registers"
    HOLDING_REGISTERS = "holding_registers"


# Modbus function code the runtime polls each table with, and the IEC area letter and size.
TABLE_FUNCTION_CODE: dict[Table, Literal[2, 4, 15, 16]] = {
    Table.DISCRETE_INPUTS: 2,
    Table.INPUT_REGISTERS: 4,
    Table.COILS: 15,
    Table.HOLDING_REGISTERS: 16,
}


class Timing(_Model):
    step_ms: int = 50
    scan_ms: int = 20
    poll_ms: int = 20
    startup_s: float = 2.0


class Scale(_Model):
    raw_min: int
    raw_max: int
    eng_min: float
    eng_max: float

    def to_raw(self, value: float) -> int:
        """Scale an engineering value to a register value, clamped and rounded."""
        span = self.eng_max - self.eng_min
        fraction = 0.0 if span == 0 else (value - self.eng_min) / span
        fraction = min(1.0, max(0.0, fraction))
        return round(self.raw_min + fraction * (self.raw_max - self.raw_min))


class IoPoint(_Model):
    tag: str
    type: Literal["BOOL", "INT"]
    direction: Literal["input", "output"]
    address: int
    description: str
    role: Literal["estop"] | None = None
    active: Literal["high", "low"] | None = None
    output_class: Literal["actuator", "indicator"] | None = Field(default=None, alias="class")
    unit: str | None = None
    scale: Scale | None = None

    @computed_field(description="The Modbus table, derived from type and direction (output only).")
    @property
    def table(self) -> Table:
        if self.type == "BOOL":
            return Table.DISCRETE_INPUTS if self.direction == "input" else Table.COILS
        return Table.INPUT_REGISTERS if self.direction == "input" else Table.HOLDING_REGISTERS

    @computed_field(description="The derived IEC located-variable address (output only).")
    @property
    def iec_location(self) -> str:
        area = "I" if self.direction == "input" else "Q"
        if self.type == "BOOL":
            return f"%{area}X{self.address // 8}.{self.address % 8}"
        return f"%{area}W{self.address}"

    @property
    def is_actuator(self) -> bool:
        return self.direction == "output" and self.output_class != "indicator"

    @property
    def is_estop(self) -> bool:
        return self.role == "estop"

    @property
    def pressed_value(self) -> bool:
        """What a BOOL operator input reads while pressed: false with normally-closed wiring."""
        return self.active != "low"

    @property
    def rest_value(self) -> bool | int:
        """What an operator input reads when nobody touches it (plant-format.md §6)."""
        return not self.pressed_value if self.type == "BOOL" else 0


# --- Components ----------------------------------------------------------------------------


class SensorDriveBind(_Model):
    command: str
    feedback: str


class ConveyorParams(_Model):
    period_s: float = 2.0


class HeaterParams(_Model):
    rate_per_s: float = 1.0


class SensorDriveSpec(_Model):
    id: str
    name: str | None = None
    bind: SensorDriveBind


class ConveyorSpec(SensorDriveSpec):
    type: Literal["conveyor"]
    params: ConveyorParams = ConveyorParams()


class HeaterSpec(SensorDriveSpec):
    type: Literal["heater"]
    params: HeaterParams = HeaterParams()


class CounterSpec(SensorDriveSpec):
    type: Literal["counter_sensor"]
    params: _Model = _Model()


class MotorParams(_Model):
    feedback_delay_s: float = 0.2


class DriveBind(_Model):
    command: str
    feedback: str | None = None


class MotorSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["motor"]
    params: MotorParams = MotorParams()
    bind: DriveBind


class PumpParams(_Model):
    flow_lps: float
    tank: str
    into: str | None = None
    feedback_delay_s: float = 0.2


class PumpSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["pump"]
    params: PumpParams
    bind: DriveBind


class AirPumpParams(_Model):
    tank: str
    feedback_delay_s: float = 0.2


class AirPumpSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["air_pump"]
    params: AirPumpParams
    bind: DriveBind


class ValveParams(_Model):
    """``tank`` is the tank the valve feeds, ``from`` the one it drains: exactly one is set."""

    flow_lps: float
    tank: str | None = None
    from_: str | None = Field(default=None, alias="from")
    travel_s: float = 0.0


class CommandBind(_Model):
    command: str


class ValveSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["valve"]
    params: ValveParams
    bind: CommandBind


class TankParams(_Model):
    capacity_l: float
    initial_l: float = 0.0
    inflow_lps: float = 0.0
    outflow_lps: float = 0.0


class TankSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["tank"]
    params: TankParams


class SettlingTankParams(TankParams):
    mixed_ntu: float
    clear_ntu: float
    settle_tau_s: float
    mix_tau_s: float = 1.0
    initial_ntu: float | None = None


class SettlingTankSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["settling_tank"]
    params: SettlingTankParams


class OutputBind(_Model):
    output: str


class LevelSwitchParams(_Model):
    tank: str
    at_pct: float
    true_when: Literal["above", "below"]
    hysteresis_pct: float = 0.0


class LevelSwitchSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["level_switch"]
    params: LevelSwitchParams
    bind: OutputBind


class LevelSensorParams(_Model):
    tank: str
    noise_pct: float = 0.0


class LevelSensorSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["level_sensor"]
    params: LevelSensorParams
    bind: OutputBind


class TurbiditySensorParams(_Model):
    tank: str
    noise_ntu: float = 0.0


class TurbiditySensorSpec(_Model):
    id: str
    name: str | None = None
    type: Literal["turbidity_sensor"]
    params: TurbiditySensorParams
    bind: OutputBind


ComponentSpec = Annotated[
    ConveyorSpec
    | HeaterSpec
    | CounterSpec
    | MotorSpec
    | PumpSpec
    | ValveSpec
    | AirPumpSpec
    | TankSpec
    | SettlingTankSpec
    | LevelSwitchSpec
    | LevelSensorSpec
    | TurbiditySensorSpec,
    Field(discriminator="type"),
]

_LEVEL_STATES: tuple[tuple[str, Literal["BOOL", "REAL"], str | None], ...] = (
    ("level_l", "REAL", "L"),
    ("level_pct", "REAL", "%"),
    ("overflow", "BOOL", None),
)

# State signals each component type exposes, in recording order, with their trace type.
COMPONENT_STATES: dict[str, tuple[tuple[str, Literal["BOOL", "REAL"], str | None], ...]] = {
    "conveyor": (
        ("running", "BOOL", None),
        ("position", "REAL", None),
    ),
    "heater": (
        ("running", "BOOL", None),
        ("temperature", "REAL", None),
    ),
    "counter_sensor": (
        ("running", "BOOL", None),
        ("count", "REAL", None),
    ),
    "motor": (("running", "BOOL", None),),
    "pump": (("running", "BOOL", None), ("flow_lps", "REAL", "L/s")),
    "valve": (("position", "REAL", None), ("flow_lps", "REAL", "L/s")),
    "air_pump": (("running", "BOOL", None),),
    "tank": _LEVEL_STATES,
    "settling_tank": (*_LEVEL_STATES, ("turbidity_ntu", "REAL", "NTU")),
    "level_switch": (("active", "BOOL", None),),
    "level_sensor": (("reading_pct", "REAL", "%"),),
    "turbidity_sensor": (("reading_ntu", "REAL", "NTU"),),
}


# --- Interlocks, faults, scenarios, assertions ------------------------------------------------


class Interlock(_Model):
    outputs: tuple[str, str]
    reason: str


class StuckSensorFault(_Model):
    id: str
    type: Literal["stuck_sensor"]
    description: str
    at_s: float = 0.0
    target: str
    value: bool | int


class SensorFailureFault(_Model):
    id: str
    type: Literal["sensor_failure"]
    description: str
    at_s: float = 0.0
    target: str
    reads: Literal["low", "high"]


class JammedActuatorFault(_Model):
    id: str
    type: Literal["jammed_actuator"]
    description: str
    at_s: float = 0.0
    target: str


class EstopFault(_Model):
    id: str
    type: Literal["estop"]
    description: str
    at_s: float
    duration_s: float


FaultSpec = Annotated[
    StuckSensorFault | SensorFailureFault | JammedActuatorFault | EstopFault,
    Field(discriminator="type"),
]


class PressAction(_Model):
    at_s: float
    press: str
    hold_s: float = 0.5


class SetAction(_Model):
    at_s: float
    set: str
    value: bool | int


Action = PressAction | SetAction


class ScenarioStart(_Model):
    """Starting conditions of one scenario. Its inputs are not operator actions."""

    inputs: dict[str, bool | int] = Field(default_factory=dict[str, bool | int])
    levels_l: dict[str, float] = Field(default_factory=dict[str, float])


class Scenario(_Model):
    id: str
    description: str
    duration_s: float
    faults: tuple[str, ...] = ()
    initial: ScenarioStart | None = None
    actions: tuple[Action, ...] = ()


class AssertionSpec(_Model):
    id: str
    text: str
    expression: str
    scenarios: tuple[str, ...] | None = None

    def applies_to(self, scenario_id: str) -> bool:
        return self.scenarios is None or scenario_id in self.scenarios


class DiagramItem(_Model):
    ref: str
    symbol: Literal[
        "tank",
        "pump",
        "valve",
        "motor",
        "level_switch",
        "level_sensor",
        "settling_tank",
        "air_pump",
        "turbidity_sensor",
        "pushbutton",
        "selector",
        "estop",
        "lamp",
    ]
    x: float
    y: float
    label: str | None = None


class PassiveItem(_Model):
    """Equipment drawn for orientation only: no tag, component or state, and not simulated."""

    passive: Literal[True]
    id: str
    symbol: Literal["filter_column"]
    x: float
    y: float
    label: str


class DiagramLink(_Model):
    from_: str = Field(alias="from")
    to: str
    kind: Literal["pipe", "signal"]


class Diagram(_Model):
    width: int
    height: int
    items: tuple[DiagramItem | PassiveItem, ...]
    links: tuple[DiagramLink, ...] = ()


class KnownBad(_Model):
    file: str
    description: str
    scenario: str
    fails: str


class Reference(_Model):
    golden: str
    known_bad: tuple[KnownBad, ...] = ()


class PlantSpec(_Model):
    """A plant definition as written (after schema validation)."""

    version: Literal[1, 2]
    id: str
    name: str
    description: str
    #: The plant this one stands for with real process times (§13); repository plants only.
    rig_time_of: str | None = None
    timing: Timing = Timing()
    io: tuple[IoPoint, ...]
    components: tuple[ComponentSpec, ...]
    interlocks: tuple[Interlock, ...] = ()
    faults: tuple[FaultSpec, ...] = ()
    scenarios: tuple[Scenario, ...]
    assertions: tuple[AssertionSpec, ...]
    diagram: Diagram | None = None
    reference: Reference | None = None

    def io_point(self, tag: str) -> IoPoint:
        for point in self.io:
            if point.tag == tag:
                return point
        raise KeyError(tag)

    def scenario(self, scenario_id: str) -> Scenario:
        for scenario in self.scenarios:
            if scenario.id == scenario_id:
                return scenario
        raise KeyError(scenario_id)

    def fault(self, fault_id: str) -> FaultSpec:
        for fault in self.faults:
            if fault.id == fault_id:
                return fault
        raise KeyError(fault_id)

    @property
    def estop_inputs(self) -> tuple[IoPoint, ...]:
        return tuple(point for point in self.io if point.is_estop)

    @property
    def actuators(self) -> tuple[IoPoint, ...]:
        return tuple(point for point in self.io if point.is_actuator)

    def driven_inputs(self) -> dict[str, str]:
        """Plant inputs and the component that drives each one."""
        driven: dict[str, str] = {}
        for component in self.components:
            match component:
                case ConveyorSpec() | HeaterSpec() | CounterSpec():
                    driven[component.bind.feedback] = component.id
                case MotorSpec() | PumpSpec() | AirPumpSpec():
                    if component.bind.feedback is not None:
                        driven[component.bind.feedback] = component.id
                case LevelSwitchSpec() | LevelSensorSpec() | TurbiditySensorSpec():
                    driven[component.bind.output] = component.id
                case ValveSpec() | TankSpec() | SettlingTankSpec():
                    pass  # drive no input; listed so a new type cannot be forgotten here
        return driven

    def operator_inputs(self) -> tuple[IoPoint, ...]:
        driven = self.driven_inputs()
        return tuple(p for p in self.io if p.direction == "input" and p.tag not in driven)

    def state_signals(self) -> list[tuple[str, Literal["BOOL", "REAL"], str | None]]:
        """Every component state signal as ``(name, type, unit)``, in component order."""
        return [
            (f"{component.id}.{state}", kind, unit)
            for component in self.components
            for state, kind, unit in COMPONENT_STATES[component.type]
        ]
