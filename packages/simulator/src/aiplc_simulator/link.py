"""The Modbus link between a plant and the PLC runtime (ADR-0004).

The plant's I/O map *is* the program's located variables. :func:`plant_device` turns the I/O map
into the runtime's ``modbus_master`` device, one I/O block per Modbus table, starting at offset 0
so that address ``n`` lands on the IEC location the plant format derives for it.
"""

from __future__ import annotations

from aiplc_plc.packaging import ModbusIoPoint, ModbusTcpDevice
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import TABLE_FUNCTION_CODE, Table

_BLOCK_START: dict[Table, str] = {
    Table.DISCRETE_INPUTS: "%IX0.0",
    Table.COILS: "%QX0.0",
    Table.INPUT_REGISTERS: "%IW0",
    Table.HOLDING_REGISTERS: "%QW0",
}

WRITE_FUNCTION_CODES = frozenset({5, 6, 15, 16})
READ_FUNCTION_CODES = frozenset({1, 2, 3, 4})


def io_points(plant: Plant) -> list[ModbusIoPoint]:
    """One block per table in use, from address 0 to the highest address the plant uses."""
    highest: dict[Table, int] = {}
    for point in plant.spec.io:
        highest[point.table] = max(highest.get(point.table, -1), point.address)
    return [
        ModbusIoPoint(
            function_code=TABLE_FUNCTION_CODE[table],
            offset=0,
            iec_location=_BLOCK_START[table],
            length=highest[table] + 1,
            cycle_time_ms=plant.spec.timing.poll_ms,
            error_handling="set-to-zero",
        )
        for table in Table
        if table in highest
    ]


def plant_device(plant: Plant, *, host: str, port: int, timeout_ms: int = 500) -> ModbusTcpDevice:
    """The device the runtime polls for ``plant`` served at ``host:port``."""
    return ModbusTcpDevice(
        name=plant.spec.id[:64] if plant.spec.id[0].isalpha() else f"plant-{plant.spec.id}",
        host=host,
        port=port,
        timeout_ms=timeout_ms,
        io_points=io_points(plant),
    )
