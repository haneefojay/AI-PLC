"""Reduce the confirmed scenarios to a component-free, scripted Modbus bench."""

from __future__ import annotations

import json
from typing import Annotated, Any, cast

from jsonschema import Draft202012Validator
from pydantic import WithJsonSchema

from aiplc_agent.engine import ROOT
from aiplc_core.kernel.errors import ValidationFailedError
from aiplc_ladder import RESERVED
from aiplc_simulator.loader import Plant, load_plant_document

DOCUMENT: dict[str, Any] = json.loads((ROOT / "schemas/io-spec.schema.json").read_text())
SCHEMA = Draft202012Validator(DOCUMENT)
MAX_BENCH_SCENARIOS = 16  # plants.v1, including the derived E-stop exercises


def _inline(value: Any) -> Any:
    """Resolve local schema references before embedding io-spec.v1 in OpenAPI."""
    if isinstance(value, dict):
        obj = cast(dict[str, Any], value)
        if "$ref" in obj:
            return _inline(DOCUMENT["$defs"][obj["$ref"].split("/")[-1]])
        return {k: _inline(v) for k, v in obj.items() if k not in ("$defs", "$schema")}
    if isinstance(value, list):
        return [_inline(v) for v in cast(list[Any], value)]
    return value


type IOSpec = Annotated[dict[str, Any], WithJsonSchema(_inline(DOCUMENT))]


def validate(spec: dict[str, Any]) -> None:
    error = next(SCHEMA.iter_errors(spec), None)  # pyright: ignore[reportUnknownMemberType]
    if error:
        message = error.message[:300]
        if error.validator == "maxItems" and list(error.path) == ["scenarios"]:
            message = "Leave at least one scenario slot for the emergency stop."
        raise ValidationFailedError(
            "Invalid I/O specification.",
            details=[
                {
                    "location": ["draft", *error.path],
                    "message": message,
                    "type": error.validator,
                }
            ],
        )
    reserved: list[dict[str, Any]] = [
        {
            "location": ["draft", "io", index, "tag"],
            "message": f"{point['tag']} is a reserved word of the PLC language. Use another tag.",
            "type": "reserved_name",
        }
        for index, point in enumerate(spec["io"])
        if point["tag"].upper() in RESERVED
    ]
    if reserved:
        # No program could declare it, so every generation would fail.
        raise ValidationFailedError(str(reserved[0]["message"]), details=reserved)
    stops = sum(point.get("role") == "estop" for point in spec["io"])
    if len(spec["scenarios"]) + stops > MAX_BENCH_SCENARIOS:
        message = (
            f"The {MAX_BENCH_SCENARIOS}-scenario bench needs {stops} slots for emergency stops."
        )
        raise ValidationFailedError(
            message,
            details=[{"location": ["draft", "scenarios"], "message": message, "type": "maxItems"}],
        )


def bench(spec: dict[str, Any]) -> Plant:
    validate(spec)
    if spec["open_questions"]:
        raise ValidationFailedError("Resolve open questions before confirming.")
    doc = {key: spec[key] for key in ("version", "io", "interlocks", "assertions", "scenarios")}
    doc.update(
        id="spec-bench",
        name="Specification checks",
        description="Scripted inputs without plant physics.",
        components=[],
    )
    try:
        plant = load_plant_document(doc)
        if not any(p.is_actuator for p in plant.spec.io):
            raise ValidationFailedError("Declare at least one actuator.")
        if not any(s.actions for s in plant.spec.scenarios):
            raise ValidationFailedError("Script at least one operator action.")
        # Exercise each E-stop after the first scripted command. The original
        # scenarios keep all process checks. Extra stops test fixed rules only.
        original = [s.id for s in plant.spec.scenarios]
        candidates = (f"emergency-{i}" for i in range(MAX_BENCH_SCENARIOS))
        available = (name for name in candidates if name not in original)
        doc["assertions"] = [
            {**a, "scenarios": a.get("scenarios", original)} for a in spec["assertions"]
        ]
        first = next(s for s in spec["scenarios"] if s.get("actions"))
        actions = first["actions"]
        t = actions[0]["at_s"] + 1
        doc["scenarios"] = [
            *spec["scenarios"],
            *[
                dict(
                    id=next(available),
                    description="Emergency stop during operation",
                    duration_s=max(5, t + 1),
                    actions=[
                        *[a for a in actions if a["at_s"] < t],
                        {"at_s": t, "set": point.tag, "value": point.estop_pressed_value},
                    ],
                )
                for point in plant.spec.estop_inputs
            ],
        ]
        return load_plant_document(doc)
    except ValueError as exc:
        raise ValidationFailedError(str(exc)[:500]) from exc
