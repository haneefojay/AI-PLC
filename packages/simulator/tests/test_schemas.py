"""Every schema example validates or fails as its name says (schemas/examples/README.md)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).parents[3]
SCHEMAS = ROOT / "schemas"
EXAMPLES = SCHEMAS / "examples"
KINDS = [
    "io-spec",
    "ladder",
    "plant",
    "trace",
    "run-event",
    "sandbox-message",
    "benchmark-task",
    "target-profile",
]


def _load(path: Path) -> Any:
    text = path.read_text(encoding="utf-8")
    return yaml.safe_load(text) if path.suffix == ".yaml" else json.loads(text)


def _validator(name: str) -> Draft202012Validator:
    schema = json.loads((SCHEMAS / f"{name}.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def _errors(kind: str, document: Any) -> list[str]:
    errors = _validator(kind).iter_errors(document)  # pyright: ignore[reportUnknownMemberType]
    return [error.message for error in errors]


def _examples(kind: str, prefix: str) -> list[Path]:
    found = sorted((EXAMPLES / kind).glob(f"{prefix}-*"))
    assert found, f"no {prefix} examples for {kind}"
    return found


@pytest.mark.parametrize("kind", KINDS)
def test_schema_is_valid_draft_2020_12(kind: str) -> None:
    _validator(kind)


@pytest.mark.parametrize(
    "path", [p for kind in KINDS for p in _examples(kind, "valid")], ids=lambda p: p.name
)
def test_valid_examples_validate(path: Path) -> None:
    errors = _errors(path.parent.name, _load(path))
    assert not errors, errors


@pytest.mark.parametrize(
    "path", [p for kind in KINDS for p in _examples(kind, "invalid")], ids=lambda p: p.name
)
def test_invalid_examples_fail(path: Path) -> None:
    assert _errors(path.parent.name, _load(path))


def test_reference_plants_validate() -> None:
    plants = sorted((ROOT / "plants").glob("*/plant.yaml"))
    for path in plants:
        errors = _errors("plant", _load(path))
        assert not errors, (path, errors)


def test_reference_ladders_validate() -> None:
    ladders = sorted((ROOT / "plants").rglob("*.ladder.json"))
    assert ladders
    for path in ladders:
        errors = _errors("ladder", _load(path))
        assert not errors, (path, errors)
