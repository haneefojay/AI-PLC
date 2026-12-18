"""Entry point of the ``aiplc-sim`` command (``aiplc_simulator.cli``).

It reads the runtime and compiler configuration from the settings (``.env``) and hands it to the
simulator, which reads no settings itself.
"""

from __future__ import annotations

import sys

from aiplc_core.kernel.config import Settings
from aiplc_core.modules.plants.reference import reference_toolchain
from aiplc_simulator import cli


def main(argv: list[str] | None = None) -> int:
    return cli.main(argv, toolchain=lambda: reference_toolchain(Settings()))


if __name__ == "__main__":
    sys.exit(main())
