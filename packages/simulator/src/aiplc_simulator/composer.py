"""Compose a model from a trusted bench and untrusted component arguments."""

from __future__ import annotations

import json
from typing import Any

from aiplc_simulator.loader import SCHEMA_PATH, Plant, load_plant_document


def catalogue() -> dict[str, Any]:
    definitions = json.loads(SCHEMA_PATH.read_text())["$defs"]
    return {
        "$defs": definitions,
        "type": "array",
        "minItems": 1,
        "maxItems": 32,
        "items": {"$ref": "#/$defs/component"},
    }


def _links(component: dict[str, Any]) -> dict[str, str]:
    params = component.get("params", {})
    return {k: params[k] for k in ("tank", "into", "from") if k in params}


def topology(parts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep graph links when excluding tunable parameters from a draft comparison."""
    return [{**part, "params": _links(part)} for part in parts]


class CompositionValidator:
    @staticmethod
    def validate(document: dict[str, Any]) -> Plant:
        if document.get("version") != 2:
            raise ValueError("Expected version 2.")
        if len(json.dumps(document, allow_nan=False).encode()) > 262144:
            raise ValueError("Plant exceeds 256 KiB.")
        plant = load_plant_document(document)
        commands: set[str] = set()
        sensors: set[str] = set()
        connected: set[str] = set()
        for component in document["components"]:
            bind = component.get("bind", {})
            if "command" in bind:
                commands.add(bind["command"])
                connected.update(_links(component).values())
            for port in ("feedback", "output"):
                if port in bind:
                    sensors.add(bind[port])
        for component in document["components"]:
            if not component.get("bind") and component["id"] not in connected:
                raise ValueError("Disconnected component.")
        actuators = {p.tag for p in plant.spec.io if p.is_actuator}
        if not sensors or commands != actuators:
            raise ValueError("Bind every actuator and provide sensor feedback.")
        return plant


class PlantComposer:
    @staticmethod
    def compose(bench: Plant, plant_id: str, components: list[dict[str, Any]]) -> Plant:
        if len(bench.spec.scenarios) >= 16:
            raise ValueError("Reserve one scenario for a sensor fault.")
        doc = dict(
            bench.document,
            version=2,
            id=plant_id,
            name="Composed plant",
            description="Closed-loop model of the confirmed specification.",
            components=components,
        )
        plant = CompositionValidator.validate(doc)
        sensor = next(
            c["bind"].get("feedback") or c["bind"].get("output")
            for c in components
            if c.get("bind", {}).get("feedback") or c.get("bind", {}).get("output")
        )
        point = next(p for p in plant.spec.io if p.tag == sensor)
        original = {s.id for s in plant.spec.scenarios}
        fault_id = next(f"feedback-{i}" for i in range(16) if f"feedback-{i}" not in original)
        doc["faults"] = [
            dict(
                id=fault_id,
                type="stuck_sensor",
                target=sensor,
                value=False if point.type == "BOOL" else 0,
                description="Feedback stuck at zero.",
            )
        ]
        exercise = next(s for s in doc["scenarios"] if s.get("actions"))
        doc["scenarios"] = [
            *doc["scenarios"],
            dict(
                exercise,
                id=fault_id,
                description="Fixed safety checks with stuck feedback.",
                faults=[fault_id],
            ),
        ]
        return CompositionValidator.validate(doc)
