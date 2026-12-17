"""The ``aiplc-sim`` command line: arguments and exit codes (runs are covered by integration)."""

from __future__ import annotations

from pathlib import Path

import pytest

from aiplc_simulator.cli import build_parser


def test_run_arguments() -> None:
    args = build_parser().parse_args(
        ["run", "--plant", "motor-start-stop", "--program", "p.st", "--scenario", "normal"]
    )
    assert (args.command, args.plant, args.program, args.scenario) == (
        "run",
        "motor-start-stop",
        "p.st",
        "normal",
    )
    assert args.seed == 0
    assert args.out is None
    assert args.plant_host == "host.docker.internal"


@pytest.mark.parametrize("command", ["check-reference", "regen-reference", "check-known-bad"])
def test_suite_commands_default_to_every_plant(command: str) -> None:
    args = build_parser().parse_args(["--plants-dir", "x", command])
    assert args.command == command
    assert args.plant is None
    assert args.plants_dir == Path("x")


def test_a_command_is_required() -> None:
    with pytest.raises(SystemExit) as raised:
        build_parser().parse_args([])
    assert raised.value.code == 2
