"""Compiler output models and the parser that reads them.

The sandbox driver (``infra/images/strucpp/driver.mjs``) answers with one JSON document. This
module validates it and turns it into typed results. It also reads STruC++'s gcc-style text
diagnostics (``program.st:6:8: error: message``) and its ST test-runner report, both of which only
exist as text.

Diagnostics are never invented, merged or reworded (docs/specs/toolchain.md section 2): the
compiler's message is kept as it is, and a diagnostic without a location keeps ``line=None``.
"""

from __future__ import annotations

import re
from typing import Literal

import structlog
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from aiplc_plc.errors import CompilerCrashedError

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.plc.diagnostics")

Severity = Literal["error", "warning", "info"]


class Diagnostic(BaseModel):
    """One compiler message, located in the submitted source when the compiler says where."""

    model_config = ConfigDict(frozen=True)

    line: int | None = Field(default=None, ge=1, description="1-based line, null if unlocated")
    column: int | None = Field(default=None, ge=1, description="1-based column")
    end_line: int | None = Field(default=None, ge=1, description="End line of the span")
    end_column: int | None = Field(default=None, ge=1, description="End column (exclusive)")
    severity: Severity
    code: str | None = Field(default=None, description="The compiler's diagnostic code")
    message: str = Field(description="The compiler's own message, unchanged")


class CompilerIdentity(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: str
    version: str


class TestRun(BaseModel):
    """Raw result of the ST unit-test runner, as the driver reports it."""

    __test__ = False  # not a pytest test class

    passed: bool
    exit_code: int | None
    output: str


class DriverOutput(BaseModel):
    """The JSON document the sandbox driver writes to stdout."""

    compiler: CompilerIdentity
    success: bool = False
    diagnostics: list[Diagnostic] = Field(default_factory=list[Diagnostic])
    formatted: str = ""
    files: dict[str, str] | None = None
    test: TestRun | None = None
    error: str | None = None


class TestCaseResult(BaseModel):
    __test__ = False

    name: str
    passed: bool
    details: list[str] = Field(default_factory=list[str])


class TestReport(BaseModel):
    """Parsed ST unit-test report. ``passed`` is true only if every case ran and passed."""

    __test__ = False

    passed: bool
    cases: list[TestCaseResult]
    diagnostics: list[Diagnostic]
    output: str


_GCC_LINE = re.compile(
    r"^(?P<file>[^\s:][^:\n]*):(?P<line>\d+|NaN):(?P<column>\d+|NaN): "
    r"(?P<severity>error|warning|info|note): (?P<message>.*)$"
)
_TEST_CASE = re.compile(r"^\s*\[(?P<status>PASS|FAIL)\] (?P<name>.*)$")
_TEST_SUMMARY = re.compile(
    r"^(?P<total>\d+) tests?, (?P<passed>\d+) passed, (?P<failed>\d+) failed"
)


def _location(value: str) -> int | None:
    return int(value) if value.isdigit() and int(value) > 0 else None


class DiagnosticsParser:
    """Reads compiler and test-runner output into typed results."""

    def parse_driver_output(self, stdout: bytes) -> DriverOutput:
        """Validate the driver's JSON document; anything else means the compiler failed."""
        try:
            output = DriverOutput.model_validate_json(stdout)
        except ValidationError as error:
            log.error("compiler_output_invalid", error=str(error), size=len(stdout))
            raise CompilerCrashedError("The compiler returned an unreadable result.") from None
        if output.error is not None:
            log.error("compiler_driver_error", error=output.error)
            raise CompilerCrashedError("The compiler rejected the request.")
        return output

    def parse_text(self, text: str) -> list[Diagnostic]:
        """Parse gcc-style diagnostics, skipping the source snippets and carets between them."""
        diagnostics: list[Diagnostic] = []
        for raw_line in text.splitlines():
            match = _GCC_LINE.match(raw_line.strip())
            if match is None:
                continue
            severity = match["severity"]
            line = _location(match["line"])
            column = _location(match["column"]) if line is not None else None
            diagnostics.append(
                Diagnostic(
                    line=line,
                    column=column,
                    severity="info" if severity == "note" else severity,  # pyright: ignore[reportArgumentType]
                    message=match["message"],
                )
            )
        return diagnostics

    def parse_test_report(self, run: TestRun) -> TestReport:
        """Parse STruC++'s test-runner report.

        Assertion details are printed before the ``[FAIL]`` line they belong to. A report with no
        test cases (for example, a test file that does not parse) never counts as passed.
        """
        cases: list[TestCaseResult] = []
        pending: list[str] = []
        summary_failed: int | None = None
        for raw_line in run.output.splitlines():
            case = _TEST_CASE.match(raw_line)
            if case is not None:
                passed = case["status"] == "PASS"
                cases.append(
                    TestCaseResult(
                        name=case["name"], passed=passed, details=[] if passed else pending
                    )
                )
                pending = []
                continue
            summary = _TEST_SUMMARY.match(raw_line.strip())
            if summary is not None:
                summary_failed = int(summary["failed"])
                continue
            if raw_line.startswith("         ") and raw_line.strip():
                pending.append(raw_line.strip())
        diagnostics = self.parse_text(run.output)
        all_passed = bool(cases) and all(case.passed for case in cases)
        passed = run.passed and run.exit_code == 0 and all_passed and summary_failed == 0
        return TestReport(passed=passed, cases=cases, diagnostics=diagnostics, output=run.output)
