"""The parser against real STruC++ v1.0.0 output captured from the sandbox image."""

from pathlib import Path

import pytest

from aiplc_plc.diagnostics import DiagnosticsParser, TestRun
from aiplc_plc.errors import CompilerCrashedError

parser = DiagnosticsParser()


def load(fixtures: Path, name: str) -> bytes:
    return (fixtures / name).read_bytes()


def test_clean_program_has_no_diagnostics(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_check_motor_start_stop.json"))
    assert output.success is True
    assert output.diagnostics == []
    assert output.compiler.name == "strucpp"
    assert output.compiler.version == "1.0.0"


def test_every_error_is_kept_in_order_with_its_span(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_check_undeclared_variables.json"))
    assert output.success is False
    assert [(d.line, d.column, d.end_column) for d in output.diagnostics] == [
        (6, 8, 9),
        (7, 8, 9),
        (8, 3, 4),
    ]
    assert [d.message for d in output.diagnostics] == [
        "Undeclared variable 'X'",
        "Undeclared variable 'Y'",
        "Undeclared variable 'C'",
    ]
    assert {d.severity for d in output.diagnostics} == {"error"}


def test_syntax_error_message_is_unchanged(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_check_missing_semicolon.json"))
    (diagnostic,) = output.diagnostics
    assert (diagnostic.line, diagnostic.column) == (6, 3)
    assert diagnostic.message == "Expected `Semicolon`, found identifier `A`."


def test_warning_does_not_fail_the_compile(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_check_narrowing_warning.json"))
    assert output.success is True
    (diagnostic,) = output.diagnostics
    assert diagnostic.severity == "warning"
    assert diagnostic.line == 6


def test_end_of_file_error_has_no_invented_location(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_check_unterminated_program.json"))
    (diagnostic,) = output.diagnostics
    assert diagnostic.line is None
    assert diagnostic.column is None
    assert diagnostic.message == "Expected `END_PROGRAM`, found `EOF`."
    assert "NaN:NaN" in output.formatted  # the compiler's own rendering is kept verbatim


@pytest.mark.parametrize("payload", [b"", b"not json", b'{"success": true}', b"[]"])
def test_unreadable_output_is_a_compiler_failure(payload: bytes) -> None:
    with pytest.raises(CompilerCrashedError):
        parser.parse_driver_output(payload)


def test_driver_refusal_is_a_compiler_failure() -> None:
    with pytest.raises(CompilerCrashedError):
        parser.parse_driver_output(
            b'{"compiler": {"name": "strucpp", "version": "1.0.0"}, "error": "bad"}'
        )


def test_gcc_text_from_the_cli(fixtures: Path) -> None:
    text = (fixtures / "cli_stderr_undeclared_variables.txt").read_text()
    diagnostics = parser.parse_text(text)
    assert [(d.line, d.column, d.message) for d in diagnostics] == [
        (6, 8, "Undeclared variable 'X'"),
        (7, 8, "Undeclared variable 'Y'"),
        (8, 3, "Undeclared variable 'C'"),
    ]


def test_gcc_text_without_location(fixtures: Path) -> None:
    text = (fixtures / "cli_stderr_unterminated_program.txt").read_text()
    (diagnostic,) = parser.parse_text(text)
    assert diagnostic.line is None
    assert diagnostic.column is None
    assert diagnostic.severity == "error"


def test_test_report_with_a_failing_case(fixtures: Path) -> None:
    output = parser.parse_driver_output(load(fixtures, "driver_test_latch.json"))
    assert output.test is not None
    report = parser.parse_test_report(output.test)
    assert report.passed is False
    assert [(c.name, c.passed) for c in report.cases] == [
        ("set latches", True),
        ("reset wins", True),
        ("deliberately failing", False),
    ]
    assert report.cases[2].details == [
        "ASSERT_TRUE failed: L.Q expected TRUE, got FALSE",
        "at tests.st:20",
    ]
    assert report.cases[0].details == []


def test_test_report_all_passing() -> None:
    run = TestRun(
        passed=True,
        exit_code=0,
        output="tests.st\n  [PASS] a\n  [PASS] b\n\n---\n2 tests, 2 passed, 0 failed\n",
    )
    assert parser.parse_test_report(run).passed is True


def test_test_file_that_does_not_parse_never_passes() -> None:
    run = TestRun(
        passed=False,
        exit_code=1,
        output="Error parsing tests.st:\n\ntests.st:7:6: error: Expected `StringLiteral`.\n",
    )
    report = parser.parse_test_report(run)
    assert report.passed is False
    assert report.cases == []
    assert [(d.line, d.column) for d in report.diagnostics] == [(7, 6)]


def test_a_report_without_cases_never_passes_even_if_the_runner_exits_zero() -> None:
    run = TestRun(passed=True, exit_code=0, output="0 tests, 0 passed, 0 failed\n")
    assert parser.parse_test_report(run).passed is False
