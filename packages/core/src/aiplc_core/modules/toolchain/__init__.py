"""Toolchain module: compiling Structured Text through ``aiplc_plc`` (docs/specs/toolchain.md).
This file is its public interface (ADR-0017 rule 2).
"""

from aiplc_core.modules.toolchain.api import (
    get_compiler_service,
    image_version,
    require_caller,
    router,
)
from aiplc_core.modules.toolchain.errors import ENGINE_ERRORS, to_app_error, toolchain_errors
from aiplc_core.modules.toolchain.module import ToolchainModule, build

__all__ = [
    "ENGINE_ERRORS",
    "ToolchainModule",
    "build",
    "get_compiler_service",
    "image_version",
    "require_caller",
    "router",
    "to_app_error",
    "toolchain_errors",
]
