"""Write the rig's I/O table from its plant definition.

``plants/wastewater-rig/plant.yaml`` is the only place the rig's addresses are written.
``hardware/wastewater-rig/io-map.md`` is generated from it, and a test fails when it is out of date:
``uv run python packages/simulator/tests/regen_rig_docs.py``.
"""

from __future__ import annotations

from pathlib import Path

from aiplc_simulator.loader import load_plant
from aiplc_simulator.model import IoPoint, PlantSpec

ROOT = Path(__file__).parents[3]
PLANT = ROOT / "plants/wastewater-rig/plant.yaml"
IO_MAP = ROOT / "hardware/wastewater-rig/io-map.md"


def _kind(point: IoPoint, spec: PlantSpec) -> str:
    if point.direction == "output":
        return "actuator" if point.is_actuator else "indicator"
    if point.tag in spec.driven_inputs():
        return "sensor"
    return "operator, normally closed" if point.active == "low" else "operator"


def _table(points: list[IoPoint], spec: PlantSpec) -> str:
    rows = [
        f"| `{p.tag}` | `{p.iec_location}` | {p.type} | {_kind(p, spec)} | {p.description} |"
        for p in points
    ]
    head = "| Tag | Address | Type | Kind | Meaning |\n| --- | --- | --- | --- | --- |"
    return "\n".join([head, *rows])


def io_map(spec: PlantSpec) -> str:
    inputs = [p for p in spec.io if p.direction == "input"]
    outputs = [p for p in spec.io if p.direction == "output"]
    return f"""# Rig I/O map

Generated from [`plants/wastewater-rig/plant.yaml`](../../plants/wastewater-rig/plant.yaml).
Do not edit it. After a change to the plant, run
`uv run python packages/simulator/tests/regen_rig_docs.py`.

Mega pin numbers are blank in [`profile.yaml`](../../plants/wastewater-rig/profile.yaml) until
the circuit diagram fixes them.

## Inputs ({len(inputs)})

{_table(inputs, spec)}

A float's tag is TRUE when the condition in its name is true. How each float is mounted and wired
to read that way is an open item ([control-rules.md](control-rules.md#open-items)).

## Outputs ({len(outputs)})

{_table(outputs, spec)}

The emergency stop rule covers the actuators. The indicators may stay on while it is pressed
([safety-rules.md](../../docs/specs/safety-rules.md)).
"""


if __name__ == "__main__":
    IO_MAP.write_text(io_map(load_plant(PLANT, allow_rig_times=True).spec), encoding="utf-8")
