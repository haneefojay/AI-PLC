import hashlib
import io
import json
import zipfile

import pytest
from pydantic import ValidationError

from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.diagnostics import CompilerIdentity
from aiplc_plc.errors import ProgramNotDeployableError
from aiplc_plc.packaging import ModbusIoPoint, ModbusTcpDevice, ProgramPackager

SOURCE = "PROGRAM p END_PROGRAM\nCONFIGURATION Config0 END_CONFIGURATION\n"


def program(files: dict[str, str] | None = None) -> CompiledProgram:
    return CompiledProgram(
        source=SOURCE,
        result=CompileResult(
            ok=True,
            diagnostics=[],
            compiler=CompilerIdentity(name="strucpp", version="1.0.0"),
            duration_ms=1,
            formatted="",
        ),
        files=files
        if files is not None
        else {
            "generated.hpp": "class Configuration_CONFIG0 : public ConfigurationInstance {};",
            "configuration.cpp": "// config",
            "pou_P.cpp": "// pou",
            "generated_debug.cpp": "// debug",
            "debug-map.json": "{}",
            "strucpp_runtime/include/iec_std_lib.hpp": "// header",
        },
    )


PLANT = ModbusTcpDevice(
    name="plant",
    host="host.docker.internal",
    port=5020,
    io_points=[
        ModbusIoPoint(function_code=2, offset=0, iec_location="%IX0.0", length=4),
        ModbusIoPoint(function_code=15, offset=0, iec_location="%QX0.0", length=2),
    ],
)


def unzip(data: bytes) -> dict[str, str]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return {info.filename: archive.read(info).decode() for info in archive.infolist()}


def test_layout_matches_the_editor_contract() -> None:
    files = unzip(ProgramPackager().package(program(), [PLANT]))
    assert set(files) == {
        "program.st",
        "defines.h",
        "c_blocks.h",
        "generated.hpp",
        "configuration.cpp",
        "pou_P.cpp",
        "generated_debug.cpp",
        "debug-map.json",
        "strucpp_runtime/include/iec_std_lib.hpp",
        "conf/modbus_master.json",
    }
    assert files["program.st"] == SOURCE
    md5 = hashlib.md5(SOURCE.encode(), usedforsecurity=False).hexdigest()
    assert f'#define PROGRAM_MD5 "{md5}"' in files["defines.h"]
    assert files["c_blocks.h"] == "// Empty file\n"


def test_modbus_master_config_for_the_runtime_plugin() -> None:
    files = unzip(ProgramPackager().package(program(), [PLANT]))
    (device,) = json.loads(files["conf/modbus_master.json"])
    assert device["name"] == "plant"
    assert device["protocol"] == "MODBUS"
    config = device["config"]
    assert config["transport"] == "tcp"
    assert (config["host"], config["port"], config["slave_id"]) == ("host.docker.internal", 5020, 1)
    assert config["io_points"] == [
        {
            "fc": 2,
            "offset": "0x0000",
            "iec_location": "%IX0.0",
            "len": 4,
            "cycle_time_ms": 50,
            "error_handling": "set-to-zero",
        },
        {
            "fc": 15,
            "offset": "0x0000",
            "iec_location": "%QX0.0",
            "len": 2,
            "cycle_time_ms": 50,
            "error_handling": "set-to-zero",
        },
    ]


def test_no_devices_means_no_modbus_config() -> None:
    assert "conf/modbus_master.json" not in unzip(ProgramPackager().package(program()))


def test_packaging_is_deterministic() -> None:
    packager = ProgramPackager()
    assert packager.package(program(), [PLANT]) == packager.package(program(), [PLANT])


def test_entries_are_deflated_with_no_executable_bits() -> None:
    with zipfile.ZipFile(io.BytesIO(ProgramPackager().package(program()))) as archive:
        for info in archive.infolist():
            assert info.compress_type == zipfile.ZIP_DEFLATED
            assert (info.external_attr >> 16) & 0o111 == 0


def test_program_without_config0_cannot_be_deployed() -> None:
    files = {"generated.hpp": "class Configuration_PLANT;", "configuration.cpp": ""}
    with pytest.raises(ProgramNotDeployableError, match="Config0"):
        ProgramPackager().package(program(files))


@pytest.mark.parametrize("name", ["../evil.cpp", "/etc/passwd", "a/../../b.cpp"])
def test_unsafe_names_are_refused(name: str) -> None:
    files = {"generated.hpp": "Configuration_CONFIG0", name: "x"}
    with pytest.raises(ProgramNotDeployableError):
        ProgramPackager().package(program(files))


@pytest.mark.parametrize("name", ["defines.h", "program.st", "conf/modbus_master.json"])
def test_compiler_output_cannot_overwrite_our_files(name: str) -> None:
    files = {"generated.hpp": "Configuration_CONFIG0", name: "x"}
    with pytest.raises(ProgramNotDeployableError):
        ProgramPackager().package(program(files))


@pytest.mark.parametrize("location", ["IX0.0", "%IX", "%ZX0.0", "%IX0.0; rm"])
def test_io_point_rejects_bad_locations(location: str) -> None:
    with pytest.raises(ValidationError):
        ModbusIoPoint(function_code=2, offset=0, iec_location=location, length=1)


def test_device_needs_io_points_and_a_safe_name() -> None:
    with pytest.raises(ValidationError):
        ModbusTcpDevice(name="plant", host="h", io_points=[])
    with pytest.raises(ValidationError):
        ModbusTcpDevice(
            name="../plant",
            host="h",
            io_points=[ModbusIoPoint(function_code=1, offset=0, iec_location="%IX0.0", length=1)],
        )
