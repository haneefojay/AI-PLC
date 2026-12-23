"""Build the program ZIP that OpenPLC Runtime v4 accepts (docs/spikes/b1-openplc-v4.md §2).

The layout mirrors OpenPLC Editor's ``compose-runtime-v4-bundle.ts``, which upstream names the
single source of truth for the upload contract: STruC++'s artefacts and runtime headers at the
ZIP root, ``program.st``, ``defines.h``, ``c_blocks.h`` and, when the program polls plants,
``conf/modbus_master.json`` for the runtime's Modbus master plugin (ADR-0004).
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from collections.abc import Mapping, Sequence
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from aiplc_plc.compiler import CompiledProgram
from aiplc_plc.errors import ProgramNotDeployableError

REQUIRED_CONFIGURATION = "Configuration_CONFIG0"
# Fixed timestamp so the same program always packs to the same bytes.
_ZIP_TIMESTAMP = (2020, 1, 1, 0, 0, 0)
_IEC_LOCATION = re.compile(r"^%[IQM][XBWDL]\d+(\.\d+)?$")
_DEVICE_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,63}$")


class ModbusIoPoint(BaseModel):
    """One block of Modbus addresses mapped onto consecutive IEC locations."""

    model_config = ConfigDict(frozen=True)

    function_code: Literal[1, 2, 3, 4, 5, 6, 15, 16]
    offset: int = Field(ge=0, le=0xFFFF)
    iec_location: str
    length: int = Field(ge=1, le=2000)
    cycle_time_ms: int = Field(default=50, ge=10, le=60_000)
    # A plant that stops answering reads as all-off rather than "last value": the safe default.
    error_handling: Literal["set-to-zero", "keep-last-value"] = "set-to-zero"

    @field_validator("iec_location")
    @classmethod
    def _check_location(cls, value: str) -> str:
        if not _IEC_LOCATION.match(value):
            raise ValueError(f"not an IEC located address: {value!r}")
        return value


class _ModbusDevice(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: str
    slave_id: int = Field(default=1, ge=0, le=255)
    timeout_ms: int = Field(default=1000, ge=50, le=60_000)
    io_points: list[ModbusIoPoint] = Field(min_length=1)

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        if not _DEVICE_NAME.match(value):
            raise ValueError(
                "device names are letters, digits, '_' and '-', starting with a letter"
            )
        return value


class ModbusTcpDevice(_ModbusDevice):
    """A Modbus TCP slave the runtime polls: a simulated plant or a simulated I/O board."""

    host: str
    port: int = Field(default=502, ge=1, le=65535)

    def transport(self) -> dict[str, object]:
        return {"transport": "tcp", "host": self.host, "port": self.port, "reconnect": True}


class ModbusRtuDevice(_ModbusDevice):
    """A Modbus RTU slave on a serial port of the runtime: the rig's I/O board."""

    serial_port: str = Field(pattern=r"^/dev/[A-Za-z0-9._/-]{1,64}$")
    baud: int = 115_200

    def transport(self) -> dict[str, object]:
        return {
            "transport": "rtu",
            "serial_port": self.serial_port,
            "baud_rate": self.baud,
            "parity": "N",
            "stop_bits": 1,
            "data_bits": 8,
        }


type ModbusDevice = ModbusTcpDevice | ModbusRtuDevice


def modbus_master_config(devices: Sequence[ModbusDevice]) -> list[dict[str, object]]:
    """The runtime ``modbus_master`` plugin's configuration for ``devices``."""
    return [
        {
            "name": device.name,
            "protocol": "MODBUS",
            "config": {
                "type": "SLAVE",
                **device.transport(),
                "timeout_ms": device.timeout_ms,
                "slave_id": device.slave_id,
                "io_points": [
                    {
                        "fc": point.function_code,
                        "offset": f"0x{point.offset:04X}",
                        "iec_location": point.iec_location,
                        "len": point.length,
                        "cycle_time_ms": point.cycle_time_ms,
                        "error_handling": point.error_handling,
                    }
                    for point in device.io_points
                ],
            },
        }
        for device in devices
    ]


def deployment_problem(files: Mapping[str, str]) -> str | None:
    """Why the runtime cannot take a program that compiled, or None."""
    if REQUIRED_CONFIGURATION not in files.get("generated.hpp", ""):
        return "The program must declare CONFIGURATION Config0 to run on the PLC runtime."
    return None


class ProgramPackager:
    """Packs a compiled program into the runtime's upload ZIP, deterministically."""

    def package(
        self, program: CompiledProgram, devices: Sequence[ModbusDevice] | None = None
    ) -> bytes:
        problem = deployment_problem(program.files)
        if problem:
            raise ProgramNotDeployableError(problem)
        files = dict(program.files)
        reserved = {"program.st", "defines.h", "c_blocks.h"}
        clash = reserved.intersection(files) | {name for name in files if name.startswith("conf/")}
        if clash:
            raise ProgramNotDeployableError(f"Unexpected compiler output: {sorted(clash)}")
        md5 = hashlib.md5(program.source.encode("utf-8"), usedforsecurity=False).hexdigest()
        files["program.st"] = program.source
        files["defines.h"] = f'#pragma once\n// Program MD5\n#define PROGRAM_MD5 "{md5}"\n'
        files["c_blocks.h"] = "// Empty file\n"
        if devices:
            files["conf/modbus_master.json"] = json.dumps(modbus_master_config(devices), indent=2)

        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name in sorted(files):
                if name.startswith("/") or ".." in name.split("/"):
                    raise ProgramNotDeployableError(f"Unsafe file name in program: {name!r}")
                info = zipfile.ZipInfo(name, date_time=_ZIP_TIMESTAMP)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                archive.writestr(info, files[name])
        return buffer.getvalue()
