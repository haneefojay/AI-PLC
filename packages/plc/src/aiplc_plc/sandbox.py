"""Throwaway, locked-down containers for running untrusted toolchain work.

Every call starts a new container from a pinned image and removes it afterwards. The container
gets no network, a read-only root filesystem, a size-limited tmpfs scratch directory, CPU,
memory and process limits, no capabilities, ``no-new-privileges`` and a non-root user
(docs/specs/toolchain.md section 5). Input is written to the container's standard input; it never
appears on a command line.
"""

from __future__ import annotations

import subprocess
import time
import uuid
from dataclasses import dataclass
from typing import Protocol

import structlog

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.plc.sandbox")

SCRATCH_DIR = "/work"
SANDBOX_USER = "10001:10001"
# docker run's own failures (daemon unreachable, image missing, bad flag) exit with 125.
DOCKER_RUN_FAILED = 125
CONTAINER_NAME_PREFIX = "aiplc-sandbox-"


@dataclass(frozen=True)
class SandboxLimits:
    """Resource limits for one sandboxed container."""

    timeout_seconds: float = 10.0
    cpus: float = 1.0
    memory_mb: int = 256
    pids: int = 64
    scratch_mb: int = 16
    # Executables may run from the scratch directory only when the work needs it
    # (STruC++'s ST test runner builds and runs a native binary there).
    scratch_exec: bool = False


@dataclass(frozen=True)
class SandboxResult:
    exit_code: int
    stdout: bytes
    stderr: bytes
    duration_ms: int
    timed_out: bool

    @property
    def docker_failed(self) -> bool:
        return self.exit_code == DOCKER_RUN_FAILED and not self.timed_out


class SandboxUnavailableError(Exception):
    """The container could not be started at all (no Docker, daemon down)."""


class ContainerRunner(Protocol):
    """Runs one command in a fresh sandboxed container and returns its output."""

    def run(
        self,
        image: str,
        args: list[str],
        *,
        stdin: bytes,
        limits: SandboxLimits,
        entrypoint: list[str] | None = None,
    ) -> SandboxResult: ...


def build_run_command(
    docker: str,
    name: str,
    image: str,
    args: list[str],
    limits: SandboxLimits,
    entrypoint: list[str] | None = None,
) -> list[str]:
    """The ``docker run`` argument list for one sandboxed container."""
    scratch_mode = "exec" if limits.scratch_exec else "noexec"
    command = [
        docker,
        "run",
        "--rm",
        "--interactive",
        "--name",
        name,
        "--network",
        "none",
        "--read-only",
        "--tmpfs",
        f"{SCRATCH_DIR}:rw,{scratch_mode},nosuid,nodev,size={limits.scratch_mb}m,"
        f"uid=10001,gid=10001,mode=0700",
        "--cpus",
        f"{limits.cpus:g}",
        "--memory",
        f"{limits.memory_mb}m",
        "--memory-swap",
        f"{limits.memory_mb}m",
        "--pids-limit",
        str(limits.pids),
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--user",
        SANDBOX_USER,
        "--label",
        "io.zoralogic.sandbox=1",
    ]
    if entrypoint is not None:
        command += ["--entrypoint", entrypoint[0]]
        args = [*entrypoint[1:], *args]
    return [*command, image, *args]


class DockerContainerRunner:
    """:class:`ContainerRunner` backed by the Docker CLI.

    On timeout, remove even a created container by name. Stopping the Docker client alone
    would leave the container running.
    """

    def __init__(self, docker: str = "docker") -> None:
        self._docker = docker

    def run(
        self,
        image: str,
        args: list[str],
        *,
        stdin: bytes,
        limits: SandboxLimits,
        entrypoint: list[str] | None = None,
    ) -> SandboxResult:
        name = f"{CONTAINER_NAME_PREFIX}{uuid.uuid4().hex}"
        command = build_run_command(self._docker, name, image, args, limits, entrypoint)
        started = time.monotonic()
        try:
            completed = subprocess.run(  # noqa: S603 - fixed argument list, no shell
                command,
                input=stdin,
                capture_output=True,
                timeout=limits.timeout_seconds,
                check=False,
            )
        except subprocess.TimeoutExpired as expired:
            self._remove(name)
            duration_ms = int((time.monotonic() - started) * 1000)
            log.warning("sandbox_timeout", image=image, timeout=limits.timeout_seconds)
            return SandboxResult(
                exit_code=-1,
                stdout=expired.stdout or b"",
                stderr=expired.stderr or b"",
                duration_ms=duration_ms,
                timed_out=True,
            )
        except OSError as error:
            log.error("sandbox_start_failed", image=image, error=str(error))
            raise SandboxUnavailableError(str(error)) from error
        duration_ms = int((time.monotonic() - started) * 1000)
        return SandboxResult(
            exit_code=completed.returncode,
            stdout=completed.stdout,
            stderr=completed.stderr,
            duration_ms=duration_ms,
            timed_out=False,
        )

    def _remove(self, name: str) -> None:
        try:
            subprocess.run(  # noqa: S603 - fixed argument list, no shell
                [self._docker, "rm", "--force", name],
                capture_output=True,
                timeout=10,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as error:
            log.error("sandbox_remove_failed", container=name, error=str(error))
