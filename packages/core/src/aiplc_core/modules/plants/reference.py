"""The reference toolchain (compiler image and PLC runtime) built from the application settings.

The simulator reads no settings itself; this is where ``AIPLC_`` configuration reaches it.
"""

from __future__ import annotations

from aiplc_core.kernel.config import Settings
from aiplc_simulator.reference import ReferenceToolchain


def reference_toolchain(settings: Settings) -> ReferenceToolchain:
    if settings.plc_runtime_password is None:
        raise RuntimeError("AIPLC_PLC_RUNTIME_PASSWORD is not set (see .env.example)")
    return ReferenceToolchain(
        docker_binary=settings.docker_binary,
        compiler_image=settings.compiler_image,
        compile_timeout_seconds=settings.compile_timeout_seconds,
        compile_test_timeout_seconds=settings.compile_test_timeout_seconds,
        runtime_url=settings.plc_runtime_url,
        runtime_username=settings.plc_runtime_username,
        runtime_password=settings.plc_runtime_password.get_secret_value(),
        runtime_image=settings.plc_runtime_image,
        runtime_ca_file=settings.plc_runtime_ca_file,
        runtime_tls_verify=settings.plc_runtime_tls_verify,
    )
