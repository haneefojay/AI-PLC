"""Short builders for ladder documents, for tests and scripted programs."""

from __future__ import annotations

from typing import Any

Doc = dict[str, Any]


def no(tag: str) -> Doc:
    return {"type": "no", "tag": tag}


def nc(tag: str) -> Doc:
    return {"type": "nc", "tag": tag}


def series(*items: Doc) -> Doc:
    return {"type": "series", "items": list(items)}


def parallel(*items: Doc) -> Doc:
    return {"type": "parallel", "items": list(items)}


def compare(left: str, op: str, right: str | int) -> Doc:
    return {"type": "compare", "op": op, "left": left, "right": right}


def coil(tag: str, kind: str = "coil") -> Doc:
    return {"type": kind, "tag": tag}


def move(value: str | int, tag: str) -> Doc:
    return {"type": "move", "value": value, "tag": tag}


def timer(kind: str, name: str, preset_ms: int | str) -> Doc:
    return {"type": kind, "name": name, "preset_ms": preset_ms}


def rung(
    logic: Doc | None,
    *outputs: Doc,
    block: Doc | None = None,
    id: str = "r1",
    comment: str = "Test.",
) -> Doc:
    return {
        "id": id,
        "kind": "logic",
        "comment": comment,
        "logic": logic,
        "block": block,
        "outputs": list(outputs),
    }


def st(text: str, id: str = "maths") -> Doc:
    return {"id": id, "kind": "st", "comment": "Maths.", "st": text}


def point(tag: str, address: int, direction: str = "input", type: str = "BOOL", **more: Any) -> Doc:
    return {"tag": tag, "type": type, "direction": direction, "address": address, **more}
