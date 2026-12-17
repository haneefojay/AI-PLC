"""The compiler adapter against the real, pinned compiler image in its sandbox."""

from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

import pytest

from aiplc_plc import pins
from aiplc_plc.compiler import CompiledProgram, CompilerService
from aiplc_plc.errors import CompileTimeoutError
from aiplc_plc.sandbox import CONTAINER_NAME_PREFIX, DockerContainerRunner, SandboxLimits

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"


def test_valid_program_compiles(compiler: CompilerService) -> None:
    result = compiler.compile((FIXTURES / "motor_start_stop.st").read_text())
    assert result.ok
    assert result.compiler.name == pins.COMPILER_NAME
    assert result.compiler.version == pins.COMPILER_VERSION
    assert not [d for d in result.diagnostics if d.severity == "error"]


def test_errors_point_at_the_right_lines(compiler: CompilerService) -> None:
    result = compiler.compile((FIXTURES / "undeclared_variables.st").read_text())
    assert not result.ok
    located = [(d.line, d.column, d.message) for d in result.diagnostics if d.severity == "error"]
    assert located[:2] == [
        (6, 8, "Undeclared variable 'X'"),
        (7, 8, "Undeclared variable 'Y'"),
    ]


def test_bundle_carries_the_runtime_sources(compiler: CompilerService) -> None:
    program = compiler.compile_for_runtime((FIXTURES / "motor_start_stop.st").read_text())
    assert isinstance(program, CompiledProgram)
    assert "generated.hpp" in program.files
    assert "configuration.cpp" in program.files
    assert any(name.startswith("strucpp_runtime/include/") for name in program.files)


def test_st_unit_tests_run(compiler: CompilerService) -> None:
    report = compiler.run_tests(
        (FIXTURES / "latch.st").read_text(), (FIXTURES / "latch_tests.st").read_text()
    )
    assert {case.name: case.passed for case in report.cases} == {
        "set latches": True,
        "reset wins": True,
        "deliberately failing": False,
    }
    assert not report.passed


# Runs inside the sandbox in place of the driver: reports what the container may do.
_PROBE = r"""
const dns = require('node:dns'), net = require('node:net'), fs = require('node:fs');
const out = {uid: process.getuid()};
const attempt = (fn) => {
  try { fn(); return 'allowed'; } catch (e) { return e.code || String(e); }
};
out.write_work = attempt(() => fs.writeFileSync('/work/x', 'x'));
out.write_root = attempt(() => fs.writeFileSync('/opt/x', 'x'));
out.write_tmp = attempt(() => fs.writeFileSync('/tmp/x', 'x'));
dns.lookup('example.com', (err) => {
  out.dns = err ? err.code : 'allowed';
  const socket = net.connect({host: '1.1.1.1', port: 443, timeout: 2000});
  const done = (result) => {
    out.connect = result; socket.destroy(); console.log(JSON.stringify(out));
  };
  socket.on('connect', () => done('allowed'));
  socket.on('timeout', () => done('ETIMEDOUT'));
  socket.on('error', (e) => done(e.code));
});
"""


def test_sandbox_has_no_network_and_a_read_only_root(
    runner: DockerContainerRunner, compiler_image: str
) -> None:
    result = runner.run(
        compiler_image,
        [],
        stdin=b"",
        limits=SandboxLimits(timeout_seconds=20),
        entrypoint=["node", "-e", _PROBE],
    )
    assert result.exit_code == 0, result.stderr.decode(errors="replace")
    probe = json.loads(result.stdout)
    assert probe["uid"] == 10001
    assert probe["write_work"] == "allowed"
    assert probe["write_root"] == "EROFS"
    assert probe["write_tmp"] == "EROFS"
    assert probe["dns"] != "allowed"
    assert probe["connect"] != "allowed"


def test_slow_compile_times_out_and_leaves_no_container(
    runner: DockerContainerRunner, compiler_image: str, docker: str
) -> None:
    # 0.3 s is less than a container takes to start, so this compile can never finish.
    impatient = CompilerService(runner, image=compiler_image, timeout_seconds=0.3)
    with pytest.raises(CompileTimeoutError):
        impatient.compile((FIXTURES / "motor_start_stop.st").read_text())
    # The container is killed at once; the daemon then removes it (--rm) in the background.
    deadline = time.monotonic() + 10
    while True:
        left = subprocess.run(  # noqa: S603 - fixed argument list
            [docker, "ps", "--all", "--quiet", "--filter", f"name={CONTAINER_NAME_PREFIX}"],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        if not left or time.monotonic() > deadline:
            break
        time.sleep(0.2)
    assert left == ""
