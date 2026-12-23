"""What each I/O address means, from the plant a program ran on."""

from __future__ import annotations

from aiplc_ladder.export import IoMeaning
from aiplc_simulator.model import IoPoint, PlantSpec


def _scaling(point: IoPoint) -> str | None:
    unit = f" {point.unit}" if point.unit else ""
    if point.scale is None:
        return f"in{unit}" if unit else None
    s = point.scale
    return f"{s.raw_min}..{s.raw_max} = {s.eng_min:g}..{s.eng_max:g}{unit}"


def io_meanings(spec: PlantSpec) -> dict[str, IoMeaning]:
    """Address (``%IX0.0``) to meaning. Only what a person operates has a contact type."""
    operated = {point.tag for point in spec.operator_inputs() if point.type == "BOOL"}
    return {
        point.iec_location: IoMeaning(
            description=point.description,
            contact=(
                None
                if point.tag not in operated
                else "normally_open"
                if point.pressed_value
                else "normally_closed"
            ),
            scaling=_scaling(point),
            estop=point.is_estop,
        )
        for point in spec.io
    }
