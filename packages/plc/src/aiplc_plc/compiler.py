"""Compile Structured Text with STruC++ inside the sandbox (ADR-0003, docs/specs/toolchain.md)."""

from __future__ import annotations

import json
from dataclasses import dataclass

import structlog

from aiplc_plc.diagnostics import (
    CompilerIdentity,
    Diagnostic,
    DiagnosticsParser,
    DriverOutput,
    TestReport,
)
from aiplc_plc.errors import (
    CompilerCrashedError,
    CompilerUnavailableError,
    CompileTimeoutError,
    SourceTooLargeError,
)
from aiplc_plc.sandbox import ContainerRunner, SandboxLimits, SandboxUnavailableError

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.plc.compiler")

MAX_SOURCE_BYTES = 64 * 1024


@dataclass(frozen=True)
class CompileResult:
    """Outcome of one compile. ``ok`` is false if and only if an error diagnostic exists."""

    ok: bool
    diagnostics: list[Diagnostic]
    compiler: CompilerIdentity
    duration_ms: int
    formatted: str


#: The first compile on a machine also loads the image from a cold disk, which can take longer than
#: a compile is allowed to. The warm-up gets its own limit; members' compiles keep theirs.
WARM_UP_TIMEOUT_SECONDS = 60.0

WARM_UP_SOURCE = """PROGRAM warm_up
  VAR
    lamp AT %QX0.0 : BOOL;
  END_VAR
  lamp := FALSE;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : warm_up;
  END_RESOURCE
END_CONFIGURATION
"""


@dataclass(frozen=True)
class CompiledProgram:
    """A program that compiled, with the files OpenPLC Runtime v4 builds from it."""

    source: str
    result: CompileResult
    files: dict[str, str]


def _check_size(text: str, what: str) -> None:
    if len(text.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise SourceTooLargeError(f"The {what} is larger than {MAX_SOURCE_BYTES // 1024} KiB.")


class CompilerService:
    """Compiles ST in a throwaway container from the pinned compiler image."""

    def __init__(
        self,
        runner: ContainerRunner,
        *,
        image: str,
        timeout_seconds: float = 10.0,
        test_timeout_seconds: float = 60.0,
        parser: DiagnosticsParser | None = None,
    ) -> None:
        self._runner = runner
        self._image = image
        self._limits = SandboxLimits(timeout_seconds=timeout_seconds)
        # Test runs build a native binary with g++: more memory, an executable scratch dir.
        self._test_limits = SandboxLimits(
            timeout_seconds=test_timeout_seconds, memory_mb=768, scratch_mb=96, scratch_exec=True
        )
        self._parser = parser or DiagnosticsParser()

    @property
    def image(self) -> str:
        return self._image

    def compile(self, source: str) -> CompileResult:
        """Compile ``source`` and return its diagnostics. Compile errors are a result."""
        _check_size(source, "source")
        output, duration_ms = self._invoke("check", {"source": source}, self._limits)
        return self._result(output, duration_ms)

    def compile_for_runtime(self, source: str) -> CompiledProgram | CompileResult:
        """Compile ``source`` for upload; returns the bare result when it does not compile."""
        _check_size(source, "source")
        output, duration_ms = self._invoke("bundle", {"source": source}, self._limits)
        result = self._result(output, duration_ms)
        if not result.ok:
            return result
        if not output.files:
            log.error("compiler_bundle_empty")
            raise CompilerCrashedError("The compiler produced no output files.")
        return CompiledProgram(source=source, result=result, files=output.files)

    def warm_up(self) -> int:
        """Compile a fixed small program so the next compile does not pay for a cold start.

        Returns how long it took in milliseconds; raises the same errors as a compile.
        """
        limits = SandboxLimits(
            timeout_seconds=max(WARM_UP_TIMEOUT_SECONDS, self._limits.timeout_seconds)
        )
        output, duration_ms = self._invoke("bundle", {"source": WARM_UP_SOURCE}, limits)
        if not self._result(output, duration_ms).ok:
            raise CompilerCrashedError("The compiler refused the warm-up program.")
        return duration_ms

    def run_tests(self, source: str, tests: str) -> TestReport:
        """Run an ST unit-test file against ``source`` with STruC++'s test runner."""
        _check_size(source, "source")
        _check_size(tests, "test file")
        output, _ = self._invoke("test", {"source": source, "tests": tests}, self._test_limits)
        if output.test is None:
            raise CompilerCrashedError("The test runner returned no report.")
        return self._parser.parse_test_report(output.test)

    def _invoke(
        self, mode: str, request: dict[str, str], limits: SandboxLimits
    ) -> tuple[DriverOutput, int]:
        stdin = json.dumps(request).encode("utf-8")
        try:
            sandbox = self._runner.run(self._image, [mode], stdin=stdin, limits=limits)
        except SandboxUnavailableError:
            raise CompilerUnavailableError("The compiler is unavailable.") from None
        if sandbox.timed_out:
            raise CompileTimeoutError(
                f"Compilation did not finish within {limits.timeout_seconds:g} seconds."
            )
        if sandbox.docker_failed:
            log.error("compiler_sandbox_failed", stderr=sandbox.stderr.decode(errors="replace"))
            raise CompilerUnavailableError("The compiler is unavailable.")
        if sandbox.exit_code != 0:
            log.error(
                "compiler_exited",
                exit_code=sandbox.exit_code,
                stderr=sandbox.stderr.decode(errors="replace")[-2000:],
            )
            raise CompilerCrashedError("The compiler stopped unexpectedly.")
        return self._parser.parse_driver_output(sandbox.stdout), sandbox.duration_ms

    def _result(self, output: DriverOutput, duration_ms: int) -> CompileResult:
        has_error = any(d.severity == "error" for d in output.diagnostics)
        if output.success == has_error:
            # A failed compile must say why, and a successful one cannot carry errors.
            log.error(
                "compiler_result_inconsistent",
                success=output.success,
                diagnostics=len(output.diagnostics),
            )
            raise CompilerCrashedError("The compiler returned an inconsistent result.")
        return CompileResult(
            ok=output.success,
            diagnostics=output.diagnostics,
            compiler=output.compiler,
            duration_ms=duration_ms,
            formatted=output.formatted,
        )
