import os
import stat
from pathlib import Path

import pytest

from aiplc_plc.sandbox import (
    DockerContainerRunner,
    SandboxLimits,
    SandboxUnavailableError,
    build_run_command,
)


def test_run_command_locks_the_container_down() -> None:
    command = build_run_command("docker", "aiplc-sandbox-x", "img:1", ["check"], SandboxLimits())
    assert command[:2] == ["docker", "run"]
    joined = " ".join(command)
    for flag in (
        "--rm",
        "--network none",
        "--read-only",
        "--cap-drop ALL",
        "--security-opt no-new-privileges",
        "--user 10001:10001",
        "--memory 256m",
        "--memory-swap 256m",
        "--pids-limit 64",
        "--cpus 1",
    ):
        assert flag in joined
    tmpfs = command[command.index("--tmpfs") + 1]
    assert tmpfs.startswith("/work:")
    assert "noexec" in tmpfs
    assert "nosuid" in tmpfs
    assert command[-2:] == ["img:1", "check"]


def test_exec_scratch_only_when_asked() -> None:
    command = build_run_command("docker", "n", "img", [], SandboxLimits(scratch_exec=True))
    tmpfs = command[command.index("--tmpfs") + 1]
    assert ",exec," in tmpfs
    assert "noexec" not in tmpfs


def test_entrypoint_override_moves_its_arguments_after_the_image() -> None:
    command = build_run_command(
        "docker", "n", "img", ["x"], SandboxLimits(), entrypoint=["node", "-e", "1"]
    )
    assert command[command.index("--entrypoint") + 1] == "node"
    assert command[-4:] == ["img", "-e", "1", "x"]


def fake_docker(tmp_path: Path, body: str) -> str:
    """A stand-in ``docker`` executable that logs its arguments and runs ``body``."""
    script = tmp_path / "docker"
    script.write_text(f'#!/bin/sh\necho "$@" >> "{tmp_path}/calls"\n{body}\n')
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    return str(script)


@pytest.mark.skipif(os.name != "posix", reason="uses a shell script as a fake docker binary")
def test_runner_passes_stdin_and_collects_output(tmp_path: Path) -> None:
    docker = fake_docker(tmp_path, 'if [ "$1" = run ]; then cat; echo err >&2; fi')
    result = DockerContainerRunner(docker).run(
        "img", ["check"], stdin=b"hello", limits=SandboxLimits()
    )
    assert result.exit_code == 0
    assert result.stdout == b"hello"
    assert result.stderr == b"err\n"
    assert result.timed_out is False


@pytest.mark.skipif(os.name != "posix", reason="uses a shell script as a fake docker binary")
def test_runner_removes_the_container_on_timeout(tmp_path: Path) -> None:
    docker = fake_docker(tmp_path, 'if [ "$1" = run ]; then sleep 5; fi')
    limits = SandboxLimits(timeout_seconds=0.3)
    result = DockerContainerRunner(docker).run("img", ["check"], stdin=b"", limits=limits)
    assert result.timed_out is True
    calls = (tmp_path / "calls").read_text().splitlines()
    run_call, remove_call = calls
    name = run_call.split()[run_call.split().index("--name") + 1]
    assert remove_call == f"rm --force {name}"


def test_missing_docker_binary_is_unavailable(tmp_path: Path) -> None:
    runner = DockerContainerRunner(str(tmp_path / "no-such-docker"))
    with pytest.raises(SandboxUnavailableError):
        runner.run("img", [], stdin=b"", limits=SandboxLimits())


@pytest.mark.skipif(os.name != "posix", reason="uses a shell script as a fake docker binary")
def test_docker_run_failure_is_flagged(tmp_path: Path) -> None:
    docker = fake_docker(tmp_path, "echo 'Cannot connect to the Docker daemon' >&2; exit 125")
    result = DockerContainerRunner(docker).run("img", [], stdin=b"", limits=SandboxLimits())
    assert result.docker_failed is True
