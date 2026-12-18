"""Modbus TCP slave that exposes a plant's I/O image to the PLC runtime.

The PLC runtime is the Modbus master: it polls this server for the plant's inputs (discrete
inputs and input registers) and writes its outputs (coils and holding registers) here, exactly
as it polls the I/O board on the physical rig (ADR-0004). The plant model reads and writes the
same :class:`IoImage` between polls.

Only the function codes the OpenPLC Runtime v4 ``modbus_master`` plugin uses are implemented:
1, 2, 3, 4 (reads), 5, 6 (single writes) and 15, 16 (multiple writes). The protocol is small and
fixed, so it is implemented here rather than through a library whose datastore API is changing;
tests check it against an independent client.
"""

from __future__ import annotations

import asyncio
import contextlib
import struct
from collections import Counter
from dataclasses import dataclass, field
from enum import IntEnum
from types import TracebackType
from typing import Self

import structlog

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.simulator.modbus")

MBAP_HEADER = struct.Struct(">HHHB")  # transaction id, protocol id, length, unit id
MAX_READ_BITS = 2000
MAX_READ_REGISTERS = 125
MAX_WRITE_BITS = 1968
MAX_WRITE_REGISTERS = 123
MAX_PDU_BYTES = 253
COIL_ON = 0xFF00
COIL_OFF = 0x0000


class FunctionCode(IntEnum):
    READ_COILS = 1
    READ_DISCRETE_INPUTS = 2
    READ_HOLDING_REGISTERS = 3
    READ_INPUT_REGISTERS = 4
    WRITE_SINGLE_COIL = 5
    WRITE_SINGLE_REGISTER = 6
    WRITE_MULTIPLE_COILS = 15
    WRITE_MULTIPLE_REGISTERS = 16


class ExceptionCode(IntEnum):
    ILLEGAL_FUNCTION = 1
    ILLEGAL_DATA_ADDRESS = 2
    ILLEGAL_DATA_VALUE = 3


class ModbusRequestError(Exception):
    """A request the slave answers with a Modbus exception response."""

    def __init__(self, code: ExceptionCode) -> None:
        super().__init__(code.name)
        self.code = code


@dataclass
class IoImage:
    """The four Modbus tables of one plant, addressed from 0.

    Inputs (``discrete_inputs``, ``input_registers``) are written by the plant model and read by
    the PLC. Outputs (``coils``, ``holding_registers``) are written by the PLC and read by the
    plant model. Registers hold unsigned 16-bit values.
    """

    coils: list[bool] = field(default_factory=lambda: [False] * 64)
    discrete_inputs: list[bool] = field(default_factory=lambda: [False] * 64)
    holding_registers: list[int] = field(default_factory=lambda: [0] * 64)
    input_registers: list[int] = field(default_factory=lambda: [0] * 64)

    @classmethod
    def sized(cls, *, bits: int, registers: int) -> IoImage:
        return cls(
            coils=[False] * bits,
            discrete_inputs=[False] * bits,
            holding_registers=[0] * registers,
            input_registers=[0] * registers,
        )


def _check_range(start: int, count: int, size: int, limit: int) -> None:
    if not 1 <= count <= limit:
        raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_VALUE)
    if start + count > size:
        raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_ADDRESS)


def pack_bits(values: list[bool]) -> bytes:
    """Pack booleans into bytes, first value in the least significant bit (Modbus order)."""
    packed = bytearray((len(values) + 7) // 8)
    for index, value in enumerate(values):
        if value:
            packed[index // 8] |= 1 << (index % 8)
    return bytes(packed)


def unpack_bits(data: bytes, count: int) -> list[bool]:
    return [bool(data[index // 8] >> (index % 8) & 1) for index in range(count)]


def handle_pdu(image: IoImage, pdu: bytes) -> bytes:
    """Apply one request PDU to ``image`` and return the response PDU.

    Raises :class:`ModbusRequestError` for requests answered with an exception response.
    """
    if not pdu:
        raise ModbusRequestError(ExceptionCode.ILLEGAL_FUNCTION)
    function = pdu[0]
    body = pdu[1:]
    try:
        code = FunctionCode(function)
    except ValueError:
        raise ModbusRequestError(ExceptionCode.ILLEGAL_FUNCTION) from None

    try:
        if code in (FunctionCode.READ_COILS, FunctionCode.READ_DISCRETE_INPUTS):
            start, count = struct.unpack(">HH", body[:4])
            table = image.coils if code is FunctionCode.READ_COILS else image.discrete_inputs
            _check_range(start, count, len(table), MAX_READ_BITS)
            data = pack_bits(table[start : start + count])
            return bytes([function, len(data)]) + data

        if code in (FunctionCode.READ_HOLDING_REGISTERS, FunctionCode.READ_INPUT_REGISTERS):
            start, count = struct.unpack(">HH", body[:4])
            registers = (
                image.holding_registers
                if code is FunctionCode.READ_HOLDING_REGISTERS
                else image.input_registers
            )
            _check_range(start, count, len(registers), MAX_READ_REGISTERS)
            values = registers[start : start + count]
            return bytes([function, count * 2]) + struct.pack(f">{count}H", *values)

        if code is FunctionCode.WRITE_SINGLE_COIL:
            address, value = struct.unpack(">HH", body[:4])
            if value not in (COIL_ON, COIL_OFF):
                raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_VALUE)
            _check_range(address, 1, len(image.coils), 1)
            image.coils[address] = value == COIL_ON
            return pdu[:5]

        if code is FunctionCode.WRITE_SINGLE_REGISTER:
            address, value = struct.unpack(">HH", body[:4])
            _check_range(address, 1, len(image.holding_registers), 1)
            image.holding_registers[address] = value
            return pdu[:5]

        if code is FunctionCode.WRITE_MULTIPLE_COILS:
            start, count, byte_count = struct.unpack(">HHB", body[:5])
            if byte_count != (count + 7) // 8 or len(body) - 5 < byte_count:
                raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_VALUE)
            _check_range(start, count, len(image.coils), MAX_WRITE_BITS)
            image.coils[start : start + count] = unpack_bits(body[5 : 5 + byte_count], count)
            return pdu[:5]

        # WRITE_MULTIPLE_REGISTERS
        start, count, byte_count = struct.unpack(">HHB", body[:5])
        if byte_count != count * 2 or len(body) - 5 < byte_count:
            raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_VALUE)
        _check_range(start, count, len(image.holding_registers), MAX_WRITE_REGISTERS)
        image.holding_registers[start : start + count] = list(
            struct.unpack(f">{count}H", body[5 : 5 + byte_count])
        )
        return pdu[:5]
    except struct.error:
        raise ModbusRequestError(ExceptionCode.ILLEGAL_DATA_VALUE) from None


def exception_pdu(function: int, code: ExceptionCode) -> bytes:
    return bytes([function | 0x80, code])


class ModbusSlaveServer:
    """Asyncio Modbus TCP server serving one :class:`IoImage`.

    Every unit id is answered with the same image. Use as an async context manager, or call
    :meth:`start` and :meth:`stop`. Pass ``port=0`` to bind a free port, then read :attr:`port`.
    """

    def __init__(self, image: IoImage, *, host: str = "127.0.0.1", port: int = 502) -> None:
        self.image = image
        self._host = host
        self._port = port
        self._server: asyncio.Server | None = None
        self.requests_served = 0
        # Requests answered, by function code: proves the PLC both reads and writes the plant.
        self.served_by_function: Counter[int] = Counter()

    @property
    def port(self) -> int:
        if self._server is None or not self._server.sockets:
            return self._port
        return int(self._server.sockets[0].getsockname()[1])

    async def start(self) -> None:
        self._server = await asyncio.start_server(self._serve, self._host, self._port)
        log.info("modbus_slave_started", host=self._host, port=self.port)

    async def stop(self) -> None:
        if self._server is not None:
            self._server.close()
            with contextlib.suppress(Exception):
                await self._server.wait_closed()
            self._server = None

    async def __aenter__(self) -> Self:
        await self.start()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.stop()

    async def _serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        peer = writer.get_extra_info("peername")
        try:
            while True:
                header = await reader.readexactly(MBAP_HEADER.size)
                transaction, protocol, length, unit = MBAP_HEADER.unpack(header)
                if protocol != 0 or not 2 <= length <= MAX_PDU_BYTES + 1:
                    log.warning("modbus_bad_frame", peer=peer, protocol=protocol, length=length)
                    break
                pdu = await reader.readexactly(length - 1)
                try:
                    response = handle_pdu(self.image, pdu)
                except ModbusRequestError as error:
                    response = exception_pdu(pdu[0] if pdu else 0, error.code)
                self.requests_served += 1
                if pdu:
                    self.served_by_function[pdu[0]] += 1
                writer.write(MBAP_HEADER.pack(transaction, 0, len(response) + 1, unit) + response)
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            writer.close()
            with contextlib.suppress(Exception):
                await writer.wait_closed()
