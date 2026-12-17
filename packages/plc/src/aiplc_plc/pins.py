"""Pinned toolchain versions (ADR-0003). One place to change when moving to a new release.

The compiler image is built from ``infra/images/strucpp`` and the runtime image is pulled by
digest (``compose.yaml``). Settings may point at other images; these are the tested pins.
"""

from __future__ import annotations

from typing import Final

COMPILER_NAME: Final = "strucpp"
COMPILER_VERSION: Final = "1.0.0"
COMPILER_IMAGE: Final = f"aiplc/strucpp:{COMPILER_VERSION}"

RUNTIME_NAME: Final = "openplc-runtime"
RUNTIME_VERSION: Final = "v4.4.1"
RUNTIME_IMAGE: Final = (
    "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1"
    "@sha256:01190a7eb7409c4ac874d9cc91b469c85c7de94f2fa53aadf3ba403111849095"
)
