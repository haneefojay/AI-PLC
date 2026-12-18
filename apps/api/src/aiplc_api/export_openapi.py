"""Write the OpenAPI document to ``apps/api/openapi.json``, or check that it is current.

    uv run python -m aiplc_api.export_openapi           # write
    uv run python -m aiplc_api.export_openapi --check   # fail if the committed file is stale

The committed document is what the web app generates its typed client from (frontend F0).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from aiplc_api.main import create_app
from aiplc_core.kernel.config import Settings

OUTPUT = Path(__file__).resolve().parents[2] / "openapi.json"


def render() -> str:
    app = create_app(Settings(_env_file=None))  # type: ignore[call-arg]
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if the file is out of date")
    args = parser.parse_args(argv)

    document = render()
    if args.check:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != document:
            print(f"{OUTPUT} is out of date. Run: make openapi", file=sys.stderr)
            return 1
        print(f"{OUTPUT} is up to date.")
        return 0

    OUTPUT.write_text(document, encoding="utf-8")
    print(f"Wrote {OUTPUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
