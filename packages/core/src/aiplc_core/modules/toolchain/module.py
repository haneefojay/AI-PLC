"""Build the toolchain module: the compiler service, configured from the kernel's settings."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import DockerContainerRunner


@dataclass(frozen=True)
class ToolchainModule:
    compiler: CompilerService


def build(kernel: Kernel) -> ToolchainModule:
    settings = kernel.settings
    return ToolchainModule(
        compiler=CompilerService(
            DockerContainerRunner(settings.docker_binary),
            image=settings.compiler_image,
            timeout_seconds=settings.container_timeout(settings.compile_timeout_seconds),
            test_timeout_seconds=settings.compile_test_timeout_seconds,
        )
    )
