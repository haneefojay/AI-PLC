import json
from dataclasses import dataclass, field
from pathlib import Path

import pytest

from aiplc_plc.compiler import (
    MAX_SOURCE_BYTES,
    WARM_UP_TIMEOUT_SECONDS,
    CompiledProgram,
    CompileResult,
    CompilerService,
)
from aiplc_plc.errors import (
    CompilerCrashedError,
    CompilerUnavailableError,
    CompileTimeoutError,
    SourceTooLargeError,
)
from aiplc_plc.sandbox import SandboxLimits, SandboxResult, SandboxUnavailableError

IMAGE = "aiplc/strucpp:test"


@dataclass
class FakeRunner:
    """Returns a scripted result and records how it was called."""

    result: SandboxResult | None = None
    unavailable: bool = False
    calls: list[tuple[str, list[str], bytes, SandboxLimits]] = field(
        default_factory=list[tuple[str, list[str], bytes, SandboxLimits]]
    )

    def run(
        self,
        image: str,
        args: list[str],
        *,
        stdin: bytes,
        limits: SandboxLimits,
        entrypoint: list[str] | None = None,
    ) -> SandboxResult:
        self.calls.append((image, args, stdin, limits))
        if self.unavailable:
            raise SandboxUnavailableError("docker: not found")
        assert self.result is not None
        return self.result


def ok(stdout: bytes, duration_ms: int = 1500) -> SandboxResult:
    return SandboxResult(
        exit_code=0, stdout=stdout, stderr=b"", duration_ms=duration_ms, timed_out=False
    )


def service(runner: FakeRunner) -> CompilerService:
    return CompilerService(runner, image=IMAGE, timeout_seconds=10, test_timeout_seconds=60)


def test_compile_sends_the_source_on_stdin_never_as_an_argument(fixtures: Path) -> None:
    runner = FakeRunner(ok((fixtures / "driver_check_motor_start_stop.json").read_bytes()))
    source = "PROGRAM main END_PROGRAM; $(rm -rf /)"
    service(runner).compile(source)
    ((image, args, stdin, limits),) = runner.calls
    assert image == IMAGE
    assert args == ["check"]
    assert json.loads(stdin) == {"source": source}
    assert limits.timeout_seconds == 10
    assert limits.scratch_exec is False


def test_compile_result_carries_diagnostics_version_and_duration(fixtures: Path) -> None:
    runner = FakeRunner(ok((fixtures / "driver_check_undeclared_variables.json").read_bytes(), 812))
    result = service(runner).compile("x")
    assert result.ok is False
    assert len(result.diagnostics) == 3
    assert result.compiler.version == "1.0.0"
    assert result.duration_ms == 812


def test_source_over_the_limit_is_refused_before_any_container_starts() -> None:
    runner = FakeRunner()
    with pytest.raises(SourceTooLargeError):
        service(runner).compile("x" * (MAX_SOURCE_BYTES + 1))
    assert runner.calls == []


def test_limit_counts_utf8_bytes_not_characters() -> None:
    with pytest.raises(SourceTooLargeError):
        service(FakeRunner()).compile("é" * (MAX_SOURCE_BYTES // 2 + 1))


def test_timeout_becomes_a_timeout_error() -> None:
    runner = FakeRunner(
        SandboxResult(exit_code=-1, stdout=b"", stderr=b"", duration_ms=10_000, timed_out=True)
    )
    with pytest.raises(CompileTimeoutError):
        service(runner).compile("x")


def test_warm_up_compiles_for_the_runtime_with_its_own_longer_limit() -> None:
    document: dict[str, object] = {
        "success": True,
        "diagnostics": [],
        "compiler": {"name": "strucpp", "version": "1.0.0"},
        "files": {"generated.hpp": "x"},
    }
    runner = FakeRunner(ok(json.dumps(document).encode(), 9_000))
    assert service(runner).warm_up() == 9_000
    ((_, args, stdin, limits),) = runner.calls
    assert args == ["bundle"]
    assert "CONFIGURATION Config0" in json.loads(stdin)["source"]
    assert limits.timeout_seconds == WARM_UP_TIMEOUT_SECONDS > 10
    slow = FakeRunner(ok(json.dumps(document).encode(), 9_000))
    CompilerService(slow, image=IMAGE, timeout_seconds=600).warm_up()
    assert slow.calls[0][3].timeout_seconds == 600


def test_docker_missing_means_compiler_unavailable() -> None:
    with pytest.raises(CompilerUnavailableError):
        service(FakeRunner(unavailable=True)).compile("x")


def test_docker_run_failure_means_compiler_unavailable() -> None:
    runner = FakeRunner(
        SandboxResult(
            exit_code=125,
            stdout=b"",
            stderr=b"Unable to find image",
            duration_ms=5,
            timed_out=False,
        )
    )
    with pytest.raises(CompilerUnavailableError):
        service(runner).compile("x")


def test_killed_compiler_is_a_crash_not_a_result() -> None:
    runner = FakeRunner(
        SandboxResult(exit_code=137, stdout=b"", stderr=b"", duration_ms=900, timed_out=False)
    )
    with pytest.raises(CompilerCrashedError):
        service(runner).compile("x")


@pytest.mark.parametrize(
    "document",
    [
        # failed without saying why
        {"compiler": {"name": "strucpp", "version": "1"}, "success": False, "diagnostics": []},
        # succeeded while reporting an error
        {
            "compiler": {"name": "strucpp", "version": "1"},
            "success": True,
            "diagnostics": [{"severity": "error", "message": "boom", "line": 1, "column": 1}],
        },
    ],
)
def test_inconsistent_results_are_never_reported(document: dict[str, object]) -> None:
    runner = FakeRunner(ok(json.dumps(document).encode()))
    with pytest.raises(CompilerCrashedError):
        service(runner).compile("x")


def test_compile_for_runtime_returns_the_files() -> None:
    document: dict[str, object] = {
        "compiler": {"name": "strucpp", "version": "1.0.0"},
        "success": True,
        "diagnostics": [],
        "files": {"generated.hpp": "class Configuration_CONFIG0;", "configuration.cpp": ""},
    }
    runner = FakeRunner(ok(json.dumps(document).encode()))
    program = service(runner).compile_for_runtime("PROGRAM p END_PROGRAM")
    assert isinstance(program, CompiledProgram)
    assert program.source == "PROGRAM p END_PROGRAM"
    assert set(program.files) == {"generated.hpp", "configuration.cpp"}
    assert runner.calls[0][1] == ["bundle"]


def test_compile_for_runtime_returns_the_diagnostics_when_it_does_not_compile(
    fixtures: Path,
) -> None:
    runner = FakeRunner(ok((fixtures / "driver_check_missing_semicolon.json").read_bytes()))
    result = service(runner).compile_for_runtime("x")
    assert isinstance(result, CompileResult)
    assert result.ok is False


def test_run_tests_uses_exec_scratch_and_its_own_timeout(fixtures: Path) -> None:
    runner = FakeRunner(ok((fixtures / "driver_test_latch.json").read_bytes()))
    report = service(runner).run_tests("source", "tests")
    ((_, args, stdin, limits),) = runner.calls
    assert args == ["test"]
    assert json.loads(stdin) == {"source": "source", "tests": "tests"}
    assert limits.scratch_exec is True
    assert limits.timeout_seconds == 60
    assert report.passed is False
    assert [c.passed for c in report.cases] == [True, True, False]
