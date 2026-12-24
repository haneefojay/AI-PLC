"""Target profiles: which pin of an I/O board carries each tag (``deploy-protocol.md`` section 1).

A blank value (``null``) is a fact nobody knows yet. This code names blanks and never fills one.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from functools import cache
from pathlib import Path
from typing import Any, Literal

import yaml
from jsonschema import Draft202012Validator
from pydantic import BaseModel, ConfigDict, Field

from aiplc_simulator.loader import Plant, version_hash
from aiplc_simulator.model import IoPoint

SCHEMA_PATH = Path(__file__).parents[4] / "schemas" / "target-profile.schema.json"
#: A0 is the Mega's digital pin 54.
FIRST_ANALOG_PIN = 54

Level = Literal["low", "high"]


class TargetProfileError(ValueError):
    """A profile that cannot be used. ``problems`` lists each one."""

    def __init__(self, source: str, problems: list[str]) -> None:
        super().__init__(f"{source}: " + "; ".join(problems))
        self.source = source
        self.problems = problems


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class Board(_Model):
    type: Literal["arduino-mega-2560", "simulated"]
    baud: int
    slave_id: int
    watchdog_ms: int


class AdcScale(_Model):
    adc_min: int
    adc_max: int
    value_min: int
    value_max: int


class TargetPoint(_Model):
    tag: str
    type: Literal["BOOL", "INT"]
    direction: Literal["input", "output"]
    address: int
    output_class: Literal["actuator", "indicator"] | None = Field(default=None, alias="class")
    pin: int | str | None
    true_level: Level | None = None
    pull_up: bool | None = None
    on_level: Level | None = None
    scale: AdcScale | None = None

    @property
    def pin_number(self) -> int | None:
        """The Mega's digital number of the pin (``A0`` is 54)."""
        if isinstance(self.pin, str):
            return FIRST_ANALOG_PIN + int(self.pin[1:])
        return self.pin

    @property
    def needed(self) -> tuple[str, ...]:
        """The values that only the circuit gives."""
        if self.direction == "output":
            return ("pin", "on_level")
        return ("pin", "scale") if self.type == "INT" else ("pin", "true_level", "pull_up")


class TargetProfile(_Model):
    version: Literal[1]
    name: str
    plant: str
    board: Board
    points: tuple[TargetPoint, ...]

    def blank_values(self) -> list[str]:
        """``ESTOP.pin`` for every value that is not known yet."""
        return [
            f"{point.tag}.{name}"
            for point in self.points
            for name in point.needed
            if getattr(point, name) is None
        ]

    @property
    def document(self) -> dict[str, Any]:
        """The canonical document: every value a point needs, also the blank ones, and no other."""
        points: list[dict[str, Any]] = []
        for point in self.points:
            fields: dict[str, Any] = {
                "tag": point.tag,
                "type": point.type,
                "direction": point.direction,
                "address": point.address,
            }
            if point.output_class is not None:
                fields["class"] = point.output_class
            for name in point.needed:
                value = getattr(point, name)
                fields[name] = value.model_dump() if isinstance(value, AdcScale) else value
            points.append(fields)
        return {**self.model_dump(exclude={"points"}), "points": points}

    @property
    def sha256(self) -> str:
        return version_hash(self.document).removeprefix("sha256:")


@cache
def _validator() -> Draft202012Validator:
    return Draft202012Validator(json.loads(SCHEMA_PATH.read_text(encoding="utf-8")))


def _innermost(error: Any) -> Any:
    """The useful part of a ``oneOf`` error: the problem in the alternative that fits best."""
    while error.context:
        by_branch: dict[Any, list[Any]] = {}
        for child in error.context:
            by_branch.setdefault(child.schema_path[0], []).append(child)
        wrong_kind = {"const", "type"}
        best = min(
            by_branch.values(),
            key=lambda found: (sum(e.validator in wrong_kind for e in found), len(found)),
        )
        error = best[0]
    return error


def load_target_profile(document: Any, *, source: str = "profile") -> TargetProfile:
    """Check a parsed profile. A profile with blank values is valid."""
    errors: list[Any] = sorted(
        _validator().iter_errors(document),  # pyright: ignore[reportUnknownMemberType]
        key=lambda error: [str(part) for part in error.absolute_path],
    )
    if errors:
        found = [_innermost(error) for error in errors[:20]]
        raise TargetProfileError(
            source,
            [
                f"{'/'.join(str(p) for p in error.absolute_path) or '(root)'}: {error.message}"
                for error in found
            ],
        )
    profile = TargetProfile.model_validate(document)
    problems: list[str] = []
    tags = Counter(point.tag for point in profile.points)
    problems += [f"points: {tag} is listed {n} times" for tag, n in tags.items() if n > 1]
    pins = Counter(p.pin_number for p in profile.points if p.pin_number is not None)
    for pin, count in pins.items():
        if count > 1:
            users = ", ".join(p.tag for p in profile.points if p.pin_number == pin)
            problems.append(f"points: {users} use the same pin, {pin}")
    for point in profile.points:
        if point.scale is not None and point.scale.adc_min >= point.scale.adc_max:
            problems.append(f"points: {point.tag}.scale: adc_min must be below adc_max")
    if problems:
        raise TargetProfileError(source, problems)
    return profile


def read_target_profile(path: Path) -> TargetProfile:
    try:
        document = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as error:
        raise TargetProfileError(str(path), [f"not valid YAML: {error}"]) from None
    return load_target_profile(document, source=str(path))


def _signature(point: IoPoint | TargetPoint) -> tuple[str, str, int, str | None]:
    output = point.direction == "output" and point.type == "BOOL"
    kind = (point.output_class or "actuator") if output else None
    return point.type, point.direction, point.address, kind


def io_problems(profile: TargetProfile, plant: Plant) -> list[str]:
    """Where the profile's points differ from the plant's I/O map."""
    if profile.plant != plant.id:
        return [f"The profile is for the plant {profile.plant!r}, not {plant.id!r}."]
    wanted = {point.tag: point for point in plant.spec.io}
    given = {point.tag: point for point in profile.points}
    problems = [f"{tag} is missing from the profile." for tag in wanted if tag not in given]
    problems += [f"{tag} is not in the plant's I/O map." for tag in given if tag not in wanted]
    for tag, point in given.items():
        if tag in wanted and _signature(point) != _signature(wanted[tag]):
            problems.append(
                f"{tag} has another type, direction, address or class than in the plant's I/O map."
            )
    return problems


def estop_problems(plant: Plant) -> list[str]:
    """E-stop inputs that a broken wire would leave unpressed."""
    if not plant.spec.estop_inputs:
        return ["The plant has no emergency stop input."]
    return [
        f"{point.tag} is not normally closed, so a broken wire would look like a released E-stop."
        for point in plant.spec.estop_inputs
        if point.active != "low"
    ]


_LINK = re.compile(r"^(?:rtu:(/dev/[A-Za-z0-9._/-]{1,64})|tcp:([A-Za-z0-9._-]{1,253}):(\d{1,5}))$")


def parse_board_link(link: str) -> str | tuple[str, int]:
    """``rtu:/dev/ttyRIG`` as its port, ``tcp:host:502`` as host and port."""
    match = _LINK.match(link)
    if match is None or ".." in link or (match.group(3) and not 1 <= int(match.group(3)) <= 65535):
        raise ValueError(f"not a board link: {link!r} (use rtu:/dev/<port> or tcp:<host>:<port>)")
    return match.group(1) or (match.group(2), int(match.group(3)))


def plant_profile(plant: Plant) -> TargetProfile:
    """The profile that belongs to a plant of the repository, ``profile.yaml`` beside it."""
    path = plant.directory / "profile.yaml" if plant.directory else None
    if path is None or not path.is_file():
        raise TargetProfileError(plant.id, ["this plant has no profile.yaml"])
    return read_target_profile(path)
