"""Write the exports of the reference programs that ``test_exporters.py`` compares with.

Run it after an intended change to an exporter, and read the difference before committing it:
``uv run python packages/ladder/tests/export/regen_golden.py``.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from samples import GOLDEN, golden_files

if __name__ == "__main__":
    GOLDEN.mkdir(exist_ok=True)
    for name, content in golden_files().items():
        (GOLDEN / name).write_bytes(content)
