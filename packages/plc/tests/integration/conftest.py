"""Fixtures for tests that need Docker: the compiler image and the compose `plc` profile.

They fail, rather than skip, when Docker or the services are missing: `-m integration` is an
explicit request to run them (`make integration`, the CI `integration` job).
"""

from __future__ import annotations

import shutil
import subprocess

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import DockerContainerRunner


@pytest.fixture(scope="session")
def settings() -> Settings:
    return Settings()


@pytest.fixture(scope="session")
def docker(settings: Settings) -> str:
    binary = shutil.which(settings.docker_binary)
    if binary is None:
        pytest.fail(f"{settings.docker_binary!r} is not on PATH; integration tests need Docker")
    return binary


@pytest.fixture(scope="session")
def compiler_image(settings: Settings, docker: str) -> str:
    found = subprocess.run(  # noqa: S603 - fixed argument list
        [docker, "image", "inspect", settings.compiler_image],
        capture_output=True,
        check=False,
    )
    if found.returncode != 0:
        pytest.fail(
            f"compiler image {settings.compiler_image} is missing: run `make compiler-image`"
        )
    return settings.compiler_image


@pytest.fixture(scope="session")
def runner(docker: str) -> DockerContainerRunner:
    return DockerContainerRunner(docker)


@pytest.fixture(scope="session")
def compiler(
    runner: DockerContainerRunner, compiler_image: str, settings: Settings
) -> CompilerService:
    service = CompilerService(
        runner,
        image=compiler_image,
        timeout_seconds=settings.compile_timeout_seconds,
        test_timeout_seconds=settings.compile_test_timeout_seconds,
    )
    service.warm_up()  # the first compile on a fresh machine can pass the compile limit
    return service
