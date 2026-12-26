"""Load and check plant definitions (``docs/specs/plant-format.md`` §10-11).

Order: YAML → JSON Schema (the source of truth) → Pydantic models → semantic rules. A plant that
fails any step is rejected with every problem found, each naming the field.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any

import yaml
from jsonschema import Draft202012Validator, ValidationError

from aiplc_simulator.assertions import AssertionSyntaxError, Temporal, parse_assertion, signals_in
from aiplc_simulator.model import (
    AirPumpSpec,
    ConveyorSpec,
    CounterSpec,
    DiagramItem,
    EstopFault,
    HeaterSpec,
    JammedActuatorFault,
    LevelSensorSpec,
    LevelSwitchSpec,
    MotorSpec,
    PassiveItem,
    PlantSpec,
    PressAction,
    PumpSpec,
    SensorFailureFault,
    SetAction,
    SettlingTankSpec,
    StuckSensorFault,
    Table,
    TankSpec,
    TurbiditySensorSpec,
    ValveSpec,
)
from aiplc_simulator.safety import RESERVED_PREFIX, rule_ids

#: Samples one scenario may record: 120 s at 10 ms, and 1200 s at 50 ms with real process times.
MAX_SAMPLES = 12_000
MAX_RIG_TIME_SAMPLES = 24_000

SCHEMA_PATH = Path(__file__).parents[4] / "schemas" / "plant.schema.json"


class PlantDefinitionError(ValueError):
    """A plant definition that cannot be used. ``problems`` lists each one."""

    def __init__(self, source: str, problems: list[str]) -> None:
        super().__init__(f"{source}: " + "; ".join(problems))
        self.source = source
        self.problems = problems


@dataclass(frozen=True)
class Plant:
    """A checked plant: its definition, parsed assertions, version hash and directory.

    ``document`` is the parsed definition the version hash was computed from, so the plant can be
    sent elsewhere (the run sandbox) and checked there against the same hash.
    """

    spec: PlantSpec
    assertions: dict[str, Temporal]
    version: str
    directory: Path | None = None
    document: Any = field(default=None, compare=False, repr=False)

    @property
    def id(self) -> str:
        return self.spec.id

    @property
    def rig_times(self) -> bool:
        """Whether this plant has real process times, so it runs in the long-run lane."""
        return self.spec.rig_time_of is not None

    @property
    def max_samples(self) -> int:
        return MAX_RIG_TIME_SAMPLES if self.rig_times else MAX_SAMPLES


@cache
def _validator() -> Draft202012Validator:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    return Draft202012Validator(schema)


def _schema_errors(document: Any) -> list[ValidationError]:
    validator = _validator()
    return list(validator.iter_errors(document))  # pyright: ignore[reportUnknownMemberType]


def version_hash(document: Any) -> str:
    """``sha256:`` + SHA-256 of the canonical JSON of a parsed definition (§11)."""
    canonical = json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return "sha256:" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _path(parts: Any) -> str:
    return "/".join(str(part) for part in parts) or "(root)"


def load_plant_document(
    document: Any,
    *,
    source: str = "plant",
    directory: Path | None = None,
    allow_rig_times: bool = False,
) -> Plant:
    """Check a parsed definition.

    ``allow_rig_times`` accepts ``rig_time_of`` and the longer scenarios that come with it. Only
    code that read the plant from the repository, or got it from code that did, may set it (§13).
    """
    errors = sorted(_schema_errors(document), key=lambda error: [str(p) for p in error.path])
    if errors:
        raise PlantDefinitionError(
            source, [f"{_path(error.path)}: {error.message}" for error in errors[:20]]
        )
    spec = PlantSpec.model_validate(document)
    problems: list[str] = []
    if spec.rig_time_of is not None:
        if not allow_rig_times:
            raise PlantDefinitionError(
                source,
                ["rig_time_of: only the plants of the repository may have real process times"],
            )
        longest = max(scenario.duration_s for scenario in spec.scenarios)
        if longest * 1000 / spec.timing.step_ms > MAX_RIG_TIME_SAMPLES:
            problems.append(f"scenarios: at most {MAX_RIG_TIME_SAMPLES} steps each")
    assertions = _check(spec, problems)
    if directory is not None:
        _check_reference_files(spec, directory, problems)
    if problems:
        raise PlantDefinitionError(source, problems)
    return Plant(
        spec=spec,
        assertions=assertions,
        version=version_hash(document),
        directory=directory,
        document=document,
    )


def load_plant(path: Path, *, allow_rig_times: bool = False) -> Plant:
    """Load ``plants/<id>/plant.yaml`` (or any definition file) and check it."""
    try:
        document = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as error:
        raise PlantDefinitionError(str(path), [f"not valid YAML: {error}"]) from None
    plant = load_plant_document(
        document, source=str(path), directory=path.parent, allow_rig_times=allow_rig_times
    )
    if plant.spec.id != path.parent.name and path.name == "plant.yaml":
        raise PlantDefinitionError(
            str(path), [f"id: {plant.spec.id!r} must equal the directory name {path.parent.name!r}"]
        )
    return plant


def _check(spec: PlantSpec, problems: list[str]) -> dict[str, Temporal]:
    tags = {point.tag: point for point in spec.io}
    components = {component.id: component for component in spec.components}

    # 1. Uniqueness.
    if len(tags) != len(spec.io):
        problems.append("io: tags must be unique")
    if len(components) != len(spec.components):
        problems.append("components: ids must be unique")
    for clash in sorted(set(tags) & set(components)):
        problems.append(f"components: id {clash!r} is also an I/O tag")
    seen: dict[tuple[Table, int], str] = {}
    for point in spec.io:
        key = (point.table, point.address)
        if key in seen:
            problems.append(
                f"io/{point.tag}: address {point.address} in {point.table} is taken by {seen[key]}"
            )
        seen[key] = point.tag

    # 2. Roles and classes.
    if not spec.estop_inputs:
        problems.append("io: at least one BOOL input needs role: estop")
    operator_tags = {point.tag for point in spec.operator_inputs()}
    for point in spec.io:
        if point.role is not None and not (point.type == "BOOL" and point.direction == "input"):
            problems.append(f"io/{point.tag}: role belongs to a BOOL input")
        if point.active is not None and not (point.type == "BOOL" and point.tag in operator_tags):
            problems.append(f"io/{point.tag}: active belongs to a BOOL input the operator drives")
        if point.output_class is not None and point.direction != "output":
            problems.append(f"io/{point.tag}: class belongs to an output")
        if (point.unit is not None or point.scale is not None) and point.type != "INT":
            problems.append(f"io/{point.tag}: unit and scale belong to an INT tag")

    # 3-4. Bindings and component references.
    driven: dict[str, str] = {}
    commanded: dict[str, str] = {}

    def bind(component_id: str, port: str, tag: str, type_: str, direction: str) -> None:
        point = tags.get(tag)
        where = f"components/{component_id}/bind/{port}"
        if point is None:
            problems.append(f"{where}: unknown tag {tag!r}")
            return
        if point.type != type_ or point.direction != direction:
            problems.append(f"{where}: {tag} must be a {type_} {direction}")
            return
        owners = driven if direction == "input" else commanded
        if tag in owners:
            problems.append(f"{where}: {tag} is already bound by {owners[tag]}")
        owners[tag] = component_id
        if direction == "input" and point.is_estop:
            problems.append(f"{where}: {tag} is an E-stop, which only the operator drives")

    def tank_ref(component_id: str, tank: str, param: str = "tank") -> None:
        if not isinstance(components.get(tank), TankSpec | SettlingTankSpec):
            problems.append(f"components/{component_id}/params/{param}: {tank!r} is not a tank")

    def settling_ref(component_id: str, tank: str) -> None:
        if not isinstance(components.get(tank), SettlingTankSpec):
            problems.append(
                f"components/{component_id}/params/tank: {tank!r} is not a settling tank"
            )

    def needs_scale(tag: str) -> None:
        point = tags.get(tag)
        if point is not None and point.scale is None:
            problems.append(f"io/{tag}: an analog sensor's register needs a scale")

    for component in spec.components:
        match component:
            case ConveyorSpec() | HeaterSpec() | CounterSpec():
                bind(component.id, "command", component.bind.command, "BOOL", "output")
                bind(
                    component.id,
                    "feedback",
                    component.bind.feedback,
                    "BOOL" if isinstance(component, ConveyorSpec) else "INT",
                    "input",
                )
                if isinstance(component, HeaterSpec):
                    needs_scale(component.bind.feedback)
            case MotorSpec() | PumpSpec() | AirPumpSpec():
                bind(component.id, "command", component.bind.command, "BOOL", "output")
                if component.bind.feedback is not None:
                    bind(component.id, "feedback", component.bind.feedback, "BOOL", "input")
                if isinstance(component, PumpSpec):
                    tank_ref(component.id, component.params.tank)
                    if component.params.into is not None:
                        tank_ref(component.id, component.params.into, "into")
                        if component.params.into == component.params.tank:
                            problems.append(
                                f"components/{component.id}/params/into: must be another tank"
                            )
                elif isinstance(component, AirPumpSpec):
                    settling_ref(component.id, component.params.tank)
            case ValveSpec():
                bind(component.id, "command", component.bind.command, "BOOL", "output")
                if component.params.tank is not None:
                    tank_ref(component.id, component.params.tank)
                if component.params.from_ is not None:
                    tank_ref(component.id, component.params.from_, "from")
            case LevelSwitchSpec():
                bind(component.id, "output", component.bind.output, "BOOL", "input")
                tank_ref(component.id, component.params.tank)
                params = component.params
                band = params.hysteresis_pct
                far = params.at_pct + (-band if params.true_when == "above" else band)
                if not 0 <= far <= 100:
                    problems.append(
                        f"components/{component.id}: the hysteresis band leaves 0-100 %"
                    )
            case LevelSensorSpec():
                bind(component.id, "output", component.bind.output, "INT", "input")
                tank_ref(component.id, component.params.tank)
                needs_scale(component.bind.output)
            case TurbiditySensorSpec():
                bind(component.id, "output", component.bind.output, "INT", "input")
                settling_ref(component.id, component.params.tank)
                needs_scale(component.bind.output)
            case TankSpec() | SettlingTankSpec():
                if component.params.initial_l > component.params.capacity_l:
                    problems.append(f"components/{component.id}: initial_l exceeds capacity_l")

    # 5. Interlocks.
    for number, interlock in enumerate(spec.interlocks, start=1):
        for tag in interlock.outputs:
            point = tags.get(tag)
            if point is None or point.direction != "output":
                problems.append(f"interlocks/{number}: {tag!r} is not an output")

    # 6. Faults.
    fault_ids = [fault.id for fault in spec.faults]
    if len(set(fault_ids)) != len(fault_ids):
        problems.append("faults: ids must be unique")
    for fault in spec.faults:
        where = f"faults/{fault.id}"
        match fault:
            case StuckSensorFault() | SensorFailureFault():
                point = tags.get(fault.target)
                if point is None or fault.target not in driven:
                    problems.append(f"{where}: target {fault.target!r} is not a plant input")
                elif isinstance(fault, SensorFailureFault) and point.type != "INT":
                    problems.append(f"{where}: sensor_failure needs an INT input")
                elif isinstance(fault, StuckSensorFault) and (
                    isinstance(fault.value, bool) != (point.type == "BOOL")
                ):
                    problems.append(f"{where}: value does not match {point.tag}'s type")
            case JammedActuatorFault():
                if not isinstance(
                    components.get(fault.target),
                    MotorSpec
                    | PumpSpec
                    | ValveSpec
                    | AirPumpSpec
                    | ConveyorSpec
                    | HeaterSpec
                    | CounterSpec,
                ):
                    targets = (
                        "motor, pump, valve or air pump"
                        if spec.version == 1
                        else "motor, pump, valve, air pump, conveyor, heater or counter sensor"
                    )
                    problems.append(f"{where}: target must be a {targets}")
            case EstopFault():
                if fault.at_s < spec.timing.startup_s:
                    problems.append(f"{where}: at_s is inside the start-up window")

    # 7. Scenarios.
    scenario_ids = [scenario.id for scenario in spec.scenarios]
    if len(set(scenario_ids)) != len(scenario_ids):
        problems.append("scenarios: ids must be unique")
    known_faults = set(fault_ids)
    for scenario in spec.scenarios:
        where = f"scenarios/{scenario.id}"
        for fault_id in scenario.faults:
            if fault_id not in known_faults:
                problems.append(f"{where}/faults: unknown fault {fault_id!r}")
                continue
            fault = spec.fault(fault_id)
            end = fault.at_s + (fault.duration_s if isinstance(fault, EstopFault) else 0)
            if end > scenario.duration_s or fault.at_s >= scenario.duration_s:
                problems.append(f"{where}/faults: {fault_id} does not fit in the scenario")
        if scenario.initial is not None:
            for tag, value in scenario.initial.inputs.items():
                if tag not in operator_tags:
                    problems.append(f"{where}/initial/inputs: {tag!r} is not an operator input")
                elif isinstance(value, bool) != (tags[tag].type == "BOOL"):
                    problems.append(f"{where}/initial/inputs: value does not match {tag}'s type")
            for tank_id, litres in scenario.initial.levels_l.items():
                tank = components.get(tank_id)
                if not isinstance(tank, TankSpec | SettlingTankSpec):
                    problems.append(f"{where}/initial/levels_l: {tank_id!r} is not a tank")
                elif litres > tank.params.capacity_l:
                    problems.append(f"{where}/initial/levels_l: {tank_id} cannot hold {litres:g} L")
        last = 0.0
        for index, action in enumerate(scenario.actions):
            target = action.press if isinstance(action, PressAction) else action.set
            point = tags.get(target)
            if target not in operator_tags or point is None:
                problems.append(f"{where}/actions/{index}: {target!r} is not an operator input")
            elif isinstance(action, PressAction) and point.type != "BOOL":
                problems.append(f"{where}/actions/{index}: press needs a BOOL input")
            elif isinstance(action, SetAction) and (
                isinstance(action.value, bool) != (point.type == "BOOL")
            ):
                problems.append(f"{where}/actions/{index}: value does not match {target}'s type")
            if action.at_s < last:
                problems.append(f"{where}/actions/{index}: actions must be in time order")
            last = action.at_s
            if not spec.timing.startup_s <= action.at_s < scenario.duration_s:
                problems.append(f"{where}/actions/{index}: at_s must be in [startup_s, duration_s)")

    # 8. Assertions.
    signals = set(tags) | {name for name, _, _ in spec.state_signals()}
    parsed: dict[str, Temporal] = {}
    for assertion in spec.assertions:
        where = f"assertions/{assertion.id}"
        if assertion.id in parsed or assertion.id.startswith(RESERVED_PREFIX):
            problems.append(f"{where}: duplicate or reserved id")
            continue
        try:
            tree = parse_assertion(assertion.expression)
        except AssertionSyntaxError as error:
            problems.append(f"{where}: {error}")
            continue
        for name in sorted(signals_in(tree) - signals):
            problems.append(f"{where}: unknown signal {name!r}")
        for scenario_id in assertion.scenarios or ():
            if scenario_id not in scenario_ids:
                problems.append(f"{where}/scenarios: unknown scenario {scenario_id!r}")
        parsed[assertion.id] = tree

    # 9. Diagram.
    if spec.diagram is not None:
        refs = [item.ref for item in spec.diagram.items if isinstance(item, DiagramItem)]
        passive = [item.id for item in spec.diagram.items if isinstance(item, PassiveItem)]
        if len(set(refs)) != len(refs):
            problems.append("diagram/items: each ref appears once")
        for ref in refs:
            if ref not in tags and ref not in components:
                problems.append(f"diagram/items: unknown ref {ref!r}")
        if len(set(passive)) != len(passive):
            problems.append("diagram/items: each passive id appears once")
        for name in passive:
            if name in tags or name in components:
                problems.append(f"diagram/items: passive {name!r} is a tag or a component")
        for link in spec.diagram.links:
            ends = {link.from_, link.to}
            if not ends <= {*refs, *passive}:
                problems.append(f"diagram/links: {link.from_} → {link.to} joins unknown items")
            elif link.kind != "pipe" and ends & set(passive):
                problems.append(
                    f"diagram/links: {link.from_} → {link.to}: only a pipe joins a passive item"
                )

    # 10. Reference programs (scenarios and named failures; files are checked separately).
    if spec.reference is not None:
        for entry in spec.reference.known_bad:
            where = f"reference/known_bad/{entry.file}"
            if entry.scenario not in scenario_ids:
                problems.append(f"{where}: unknown scenario {entry.scenario!r}")
                continue
            scenario = spec.scenario(entry.scenario)
            applicable = {a.id for a in spec.assertions if a.applies_to(scenario.id)}
            applicable |= rule_ids(spec, scenario)
            if entry.fails not in applicable:
                problems.append(f"{where}: {entry.fails} does not apply to {entry.scenario}")
    return parsed


def _check_reference_files(spec: PlantSpec, directory: Path, problems: list[str]) -> None:
    if spec.reference is None:
        return
    files = [spec.reference.golden, *(entry.file for entry in spec.reference.known_bad)]
    root = directory.resolve()
    for name in files:
        path = (directory / name).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            problems.append(f"reference: {name} is missing")
