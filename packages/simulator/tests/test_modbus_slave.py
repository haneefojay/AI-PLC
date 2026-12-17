"""The Modbus TCP slave, checked frame by frame and against an independent client (pymodbus)."""

import asyncio
import struct
from collections.abc import AsyncIterator

import pytest
from pymodbus.client import AsyncModbusTcpClient

from aiplc_simulator.modbus_slave import (
    ExceptionCode,
    IoImage,
    ModbusRequestError,
    ModbusSlaveServer,
    handle_pdu,
    pack_bits,
    unpack_bits,
)


def test_bit_packing_is_lsb_first() -> None:
    values = [True, False, True, True, False, False, False, False, True]
    assert pack_bits(values) == bytes([0b00001101, 0b00000001])
    assert unpack_bits(pack_bits(values), len(values)) == values


def test_read_discrete_inputs_frame() -> None:
    image = IoImage.sized(bits=16, registers=4)
    image.discrete_inputs[0] = image.discrete_inputs[3] = True
    assert handle_pdu(image, bytes([2, 0, 0, 0, 4])) == bytes([2, 1, 0b1001])


def test_write_multiple_coils_frame() -> None:
    image = IoImage.sized(bits=16, registers=4)
    response = handle_pdu(image, bytes([15, 0, 0, 0, 2, 1, 0b01]))
    assert response == bytes([15, 0, 0, 0, 2])
    assert image.coils[:2] == [True, False]


def test_register_round_trip_frames() -> None:
    image = IoImage.sized(bits=8, registers=8)
    handle_pdu(image, bytes([16, 0, 2, 0, 2, 4]) + struct.pack(">HH", 1234, 65535))
    assert image.holding_registers[2:4] == [1234, 65535]
    image.input_registers[0] = 42
    assert handle_pdu(image, bytes([4, 0, 0, 0, 1])) == bytes([4, 2, 0, 42])


@pytest.mark.parametrize(
    ("pdu", "code"),
    [
        (bytes([7]), ExceptionCode.ILLEGAL_FUNCTION),
        (bytes([]), ExceptionCode.ILLEGAL_FUNCTION),
        (bytes([2, 0, 14, 0, 4]), ExceptionCode.ILLEGAL_DATA_ADDRESS),  # past the end
        (bytes([1, 0, 0, 0, 0]), ExceptionCode.ILLEGAL_DATA_VALUE),  # zero count
        (bytes([5, 0, 0, 0x12, 0x34]), ExceptionCode.ILLEGAL_DATA_VALUE),  # coil not ON/OFF
        (bytes([15, 0, 0, 0, 9, 1, 0xFF]), ExceptionCode.ILLEGAL_DATA_VALUE),  # byte count wrong
        (bytes([3, 0]), ExceptionCode.ILLEGAL_DATA_VALUE),  # truncated
    ],
)
def test_bad_requests_get_exception_codes(pdu: bytes, code: ExceptionCode) -> None:
    with pytest.raises(ModbusRequestError) as caught:
        handle_pdu(IoImage.sized(bits=16, registers=4), pdu)
    assert caught.value.code is code


@pytest.fixture
async def served() -> AsyncIterator[tuple[IoImage, AsyncModbusTcpClient]]:
    image = IoImage.sized(bits=32, registers=16)
    async with ModbusSlaveServer(image, port=0) as server:
        client = AsyncModbusTcpClient("127.0.0.1", port=server.port, timeout=2)
        await client.connect()
        try:
            yield image, client
        finally:
            client.close()


async def test_independent_client_reads_inputs(
    served: tuple[IoImage, AsyncModbusTcpClient],
) -> None:
    image, client = served
    image.discrete_inputs[1] = image.discrete_inputs[9] = True
    image.input_registers[3] = 777
    bits = await client.read_discrete_inputs(0, count=10, device_id=1)
    registers = await client.read_input_registers(3, count=1, device_id=1)
    assert bits.bits[:10] == [False, True] + [False] * 7 + [True]
    assert registers.registers == [777]


async def test_independent_client_writes_outputs(
    served: tuple[IoImage, AsyncModbusTcpClient],
) -> None:
    image, client = served
    await client.write_coils(4, [True, False, True], device_id=1)
    await client.write_coil(0, True, device_id=1)
    await client.write_registers(1, [10, 20], device_id=1)
    await client.write_register(0, 5, device_id=1)
    coils = await client.read_coils(0, count=8, device_id=1)
    holding = await client.read_holding_registers(0, count=3, device_id=1)
    assert image.coils[:7] == [True, False, False, False, True, False, True]
    assert coils.bits[:7] == image.coils[:7]
    assert holding.registers == [5, 10, 20]


async def test_out_of_range_read_returns_an_exception_response(
    served: tuple[IoImage, AsyncModbusTcpClient],
) -> None:
    _, client = served
    response = await client.read_coils(30, count=5, device_id=1)
    assert response.isError()
    assert response.exception_code == ExceptionCode.ILLEGAL_DATA_ADDRESS


async def test_a_bad_frame_closes_only_that_connection() -> None:
    image = IoImage.sized(bits=8, registers=8)
    async with ModbusSlaveServer(image, port=0) as server:
        reader, writer = await asyncio.open_connection("127.0.0.1", server.port)
        writer.write(struct.pack(">HHHB", 1, 99, 6, 1) + bytes([1, 0, 0, 0, 1]))  # protocol 99
        await writer.drain()
        assert await reader.read() == b""  # server hung up
        writer.close()
        client = AsyncModbusTcpClient("127.0.0.1", port=server.port, timeout=2)
        await client.connect()
        assert not (await client.read_coils(0, count=1, device_id=1)).isError()
        client.close()
