"""What the names in a ladder model mean (``ladder-model.md`` section 3).

:func:`check_document` guards the raw JSON before it is parsed, :func:`parse_ladder` turns it into a
model, and :func:`validate` reports every problem with its rung and path.
"""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field

from pydantic import ValidationError

from aiplc_ladder import st_block
from aiplc_ladder.errors import LadderInvalidError, LadderTooLargeError, Problem
from aiplc_ladder.models import (
    INT_MAX,
    INT_MIN,
    Block,
    Coil,
    Compare,
    Contact,
    LadderIoPoint,
    LadderModel,
    Logic,
    LogicRung,
    Move,
    Parallel,
    Series,
    StRung,
    Timer,
    UpCounter,
    block_members,
    blocks,
)
from aiplc_ladder.reserved import RESERVED

MAX_DOCUMENT_BYTES = 256 * 1024
MAX_DOCUMENT_DEPTH = 40
MAX_LOGIC_DEPTH = 8
MAX_ELEMENTS = 2000
MAX_PROBLEMS = 50


def check_document(document: object) -> object:
    """Refuse a document that is too large or too deep, without recursion."""
    level: list[object] = [document]
    depth = 0
    while level:
        depth += 1
        if depth > MAX_DOCUMENT_DEPTH:
            raise LadderTooLargeError(
                f"The ladder model is nested more than {MAX_DOCUMENT_DEPTH} levels deep."
            )
        below: list[object] = []
        for value in level:
            if isinstance(value, dict):
                below.extend(value.values())  # pyright: ignore[reportUnknownArgumentType, reportUnknownMemberType]
            elif isinstance(value, list):
                below.extend(value)  # pyright: ignore[reportUnknownArgumentType]
        level = below
    if len(json.dumps(document, ensure_ascii=False).encode(errors="replace")) > MAX_DOCUMENT_BYTES:
        raise LadderTooLargeError(
            f"The ladder model is larger than {MAX_DOCUMENT_BYTES // 1024} KiB."
        )
    return document


#: The union tags and scalar kinds Pydantic adds to a location; the document has no such keys.
_UNION_TAGS = {
    *("logic", "st", "no", "nc", "compare", "series", "parallel", "coil", "set", "reset", "move"),
    *("ton", "tof", "tp", "ctu", "ctd"),
}
_TREE_FIELDS = {"logic", "block", "reset", "load"}
_SCALAR_FIELDS = {"right", "value", "initial", "preset_ms"}


def _location(parts: Sequence[str | int]) -> str:
    text = ""
    previous: str | int = ""
    for part in parts:
        if isinstance(part, int):
            text += f"[{part}]"
        elif previous in _SCALAR_FIELDS or (
            (isinstance(previous, int) or previous in _TREE_FIELDS) and part in _UNION_TAGS
        ):
            previous = ""
            continue
        else:
            text += f".{part}" if text else part
        previous = part
    return text


def parse_ladder(document: object) -> LadderModel:
    """The model in ``document``. Raises when it is too large or its shape is wrong."""
    check_document(document)
    try:
        return LadderModel.model_validate(document)
    except ValidationError as error:
        raise LadderInvalidError(
            [
                Problem(code="shape", message=item["msg"], path=_location(item["loc"]))
                for item in error.errors(include_url=False, include_context=False)[:MAX_PROBLEMS]
            ]
        ) from None


# --- Symbols ------------------------------------------------------------------------------------


@dataclass
class _Writer:
    kind: str
    rung: str
    path: str


@dataclass
class _Checker:
    model: LadderModel
    problems: list[Problem] = field(default_factory=list[Problem])
    types: dict[str, str] = field(default_factory=dict[str, str])
    writers: dict[str, list[_Writer]] = field(
        default_factory=lambda: defaultdict[str, list[_Writer]](list)
    )
    #: ST block targets with the names their values depend on.
    maths: dict[str, set[str]] = field(default_factory=dict[str, set[str]])
    elements: int = 0

    def report(self, code: str, message: str, path: str, rung: str | None = None) -> None:
        self.problems.append(Problem(code=code, message=message, path=path, rung=rung))

    # Declarations

    def declare(self) -> None:
        model = self.model
        self.io = {point.tag: point for point in model.io}
        places: set[tuple[str, str, int]] = set()
        names: list[tuple[str, str, str, str | None]] = []
        for index, point in enumerate(model.io):
            path = f"io[{index}]"
            names.append((point.tag, point.type, f"{path}.tag", None))
            place = (point.type, point.direction, point.address)
            if place in places:
                self.report(
                    "duplicate_address", f"{point.location} is used twice.", f"{path}.address"
                )
            places.add(place)
            if point.type == "INT" and point.address > 31:
                self.report("bad_address", "An INT address is 0 to 31.", f"{path}.address")
            if point.direction == "input" and point.output_class is not None:
                self.report("bad_class", "Only an output has a class.", f"{path}.class")
        for index, variable in enumerate(model.variables):
            path = f"variables[{index}]"
            names.append((variable.name, variable.type, f"{path}.name", None))
            initial = variable.initial
            if initial is not None and isinstance(initial, bool) != (variable.type == "BOOL"):
                self.report(
                    "bad_initial",
                    f"The initial value of {variable.name} is not {_a(variable.type)}.",
                    f"{path}.initial",
                )
        for index, time in enumerate(model.times):
            names.append((time.name, "TIME", f"times[{index}].name", None))
        for index, rung, block in blocks(model):
            names.append((block.name, "BLOCK", f"rungs[{index}].block.name", rung.id))
            for member, kind in block_members(block).items():
                self.types[f"{block.name}.{member}"] = kind
        seen: set[str] = set()
        for name, kind, path, rung_id in names:
            if name in RESERVED:
                self.report("reserved_name", f"{name} is a reserved word.", path, rung_id)
            if name in seen:
                self.report("duplicate_name", f"{name} is already used.", path, rung_id)
            seen.add(name)
            self.types.setdefault(name, kind)
        program = model.name.upper()
        if program in RESERVED:
            self.report("reserved_name", f"{model.name} is a reserved word.", "name")
        if program in seen:
            self.report("duplicate_name", f"{model.name} is also the name of a value.", "name")

    # Names

    def expect(self, name: str, kind: str, path: str, rung: str) -> bool:
        found = self.types.get(name)
        if found is None:
            self.report("unknown_name", f"{name} is not declared.", path, rung)
        elif found == "BLOCK":
            self.report("wrong_type", f"{name} is a timer or counter; use {name}.Q.", path, rung)
        elif found != kind:
            self.report("wrong_type", f"{name} is {_a(found)}, not {_a(kind)}.", path, rung)
        return found == kind

    def write(self, tag: str, kind: str, path: str, rung: str) -> None:
        point = self.io.get(tag)
        if point is not None and point.direction == "input":
            self.report("input_written", f"{tag} is an input; it cannot be written.", path, rung)
            return
        self.writers[tag].append(_Writer(kind, rung, path))

    # Logic

    def logic(self, logic: Logic, path: str, rung: str, depth: int = 1) -> None:
        self.elements += 1
        match logic:
            case Contact(tag=tag):
                self.expect(tag, "BOOL", f"{path}.tag", rung)
            case Compare():
                self.compare(logic, path, rung)
            case Series(items=items) | Parallel(items=items):
                if depth > MAX_LOGIC_DEPTH:
                    self.report(
                        "too_deep", f"Nest branches at most {MAX_LOGIC_DEPTH} deep.", path, rung
                    )
                    return
                for index, item in enumerate(items):
                    self.logic(item, f"{path}.items[{index}]", rung, depth + 1)

    def compare(self, compare: Compare, path: str, rung: str) -> None:
        right = compare.right
        if compare.left.endswith(".ET"):
            self.expect(compare.left, "TIME", f"{path}.left", rung)
            if isinstance(right, str) and right not in self.types:
                self.expect(right, "TIME", f"{path}.right", rung)
            elif self.types[right] != "TIME" if isinstance(right, str) else right < 0:
                self.report(
                    "bad_value",
                    f"Compare {compare.left} with a number of milliseconds or a named time.",
                    f"{path}.right",
                    rung,
                )
            return
        self.expect(compare.left, "INT", f"{path}.left", rung)
        if isinstance(right, str):
            self.expect(right, "INT", f"{path}.right", rung)
        elif not INT_MIN <= right <= INT_MAX:
            self.report("bad_value", f"{right} does not fit an INT.", f"{path}.right", rung)

    # Rungs

    def rungs(self) -> None:
        ids = Counter(rung.id for rung in self.model.rungs)
        repeated: set[str] = set()
        for index, rung in enumerate(self.model.rungs):
            path = f"rungs[{index}]"
            if ids[rung.id] > 1:
                if rung.id in repeated:
                    self.report(
                        "duplicate_rung",
                        f"The rung id {rung.id} is used twice.",
                        f"{path}.id",
                        rung.id,
                    )
                repeated.add(rung.id)
            if isinstance(rung, StRung):
                self.st_rung(rung, path)
            else:
                self.logic_rung(rung, path)
        if self.elements > MAX_ELEMENTS:
            self.report(
                "too_large", f"Use at most {MAX_ELEMENTS} logic elements in a program.", "rungs"
            )

    def logic_rung(self, rung: LogicRung, path: str) -> None:
        if rung.block is None and not rung.outputs:
            self.report("empty_rung", "The rung has no block and no output.", path, rung.id)
        if rung.logic is not None:
            self.logic(rung.logic, f"{path}.logic", rung.id)
        elif rung.block is not None or any(isinstance(o, Coil) for o in rung.outputs):
            self.report(
                "missing_logic", "A block or a coil needs conditions.", f"{path}.logic", rung.id
            )
        if rung.block is not None:
            self.block(rung.block, f"{path}.block", rung.id)
        for index, output in enumerate(rung.outputs):
            where = f"{path}.outputs[{index}]"
            if isinstance(output, Move):
                if self.expect(output.tag, "INT", f"{where}.tag", rung.id):
                    self.write(output.tag, "move", f"{where}.tag", rung.id)
                if isinstance(output.value, str):
                    self.expect(output.value, "INT", f"{where}.value", rung.id)
            elif self.expect(output.tag, "BOOL", f"{where}.tag", rung.id):
                self.write(output.tag, output.type, f"{where}.tag", rung.id)

    def block(self, block: Block, path: str, rung: str) -> None:
        if isinstance(block, Timer):
            if isinstance(block.preset_ms, str):
                self.expect(block.preset_ms, "TIME", f"{path}.preset_ms", rung)
            return
        if isinstance(block, UpCounter):
            self.logic(block.reset, f"{path}.reset", rung)
        else:
            self.logic(block.load, f"{path}.load", rung)

    # ST blocks

    def st_rung(self, rung: StRung, path: str) -> None:
        path = f"{path}.st"
        try:
            assignments = st_block.parse(rung.st)
        except st_block.StBlockError as error:
            self.report(error.code, str(error), path, rung.id)
            return
        for assignment in assignments:
            target = assignment.target
            point = self.io.get(target)
            used = set(st_block.references(assignment.value))
            known = all([self.st_name(name, path, rung.id) for name in sorted(used)])
            if not self.st_name(target, path, rung.id):
                continue
            if point is not None and point.is_actuator:
                self.report(
                    "st_actuator",
                    f"{target} drives equipment, so an ST block may not write it. "
                    "Use a move on a rung.",
                    path,
                    rung.id,
                )
            self.write(target, "st", path, rung.id)
            self.maths.setdefault(target, set()).update(used)
            if known:
                self.st_range(assignment, path, rung.id)

    def st_name(self, name: str, path: str, rung: str) -> bool:
        found = self.types.get(name)
        if found is None:
            self.report("unknown_name", f"{name} is not declared.", path, rung)
        elif found != "INT":
            self.report("st_not_int", f"{name} is not an INT; ST blocks use INTs only.", path, rung)
        return found == "INT"

    def st_range(self, assignment: st_block.Assignment, path: str, rung: str) -> None:
        try:
            low, high = st_block.value_range(assignment.value, {})
        except st_block.StBlockError as error:
            self.report(error.code, f"{assignment.target}: {error}", path, rung)
            return
        if low < INT_MIN or high > INT_MAX:
            self.report(
                "st_overflow",
                f"{assignment.target} can become {low if low < INT_MIN else high}, which does not "
                "fit an INT. Wrap the value in LIMIT(-32768, ..., 32767).",
                path,
                rung,
            )

    # Writers

    def ownership(self) -> None:
        for tag, writers in self.writers.items():
            kinds = [writer.kind for writer in writers]
            last = writers[-1]
            if "st" in kinds and len(writers) > 1:
                self.report(
                    "st_two_writers",
                    f"{tag} is written by an ST block and also somewhere else.",
                    last.path,
                    last.rung,
                )
            if kinds.count("coil") > 1:
                second = [w for w in writers if w.kind == "coil"][1]
                self.report(
                    "double_coil",
                    f"{tag} already has a coil on rung {writers[0].rung}; the last one would win.",
                    second.path,
                    second.rung,
                )
            elif "coil" in kinds and ("set" in kinds or "reset" in kinds):
                self.report(
                    "mixed_coils",
                    f"{tag} has a normal coil and also a set or reset coil.",
                    last.path,
                    last.rung,
                )
            by_rung: dict[str, set[str]] = defaultdict(set)
            for writer in writers:
                by_rung[writer.rung].add(writer.kind)
                if {"set", "reset"} <= by_rung[writer.rung]:
                    self.report(
                        "mixed_coils",
                        f"The rung both sets and resets {tag}.",
                        writer.path,
                        writer.rung,
                    )
                    break
        for tag in _in_cycles(self.maths):
            writer = self.writers[tag][0]
            self.report(
                "st_feedback",
                f"{tag} depends on its own previous value; an ST block cannot hold a state.",
                writer.path,
                writer.rung,
            )


def _in_cycles(graph: dict[str, set[str]]) -> Iterator[str]:
    """The nodes that can reach themselves."""
    for start in graph:
        reached: set[str] = set()
        waiting = list(graph[start])
        while waiting:
            name = waiting.pop()
            if name in reached:
                continue
            reached.add(name)
            waiting.extend(graph.get(name, ()))
        if start in reached:
            yield start


def _a(kind: str) -> str:
    return {"INT": "an INT", "BOOL": "a BOOL", "TIME": "a time"}.get(kind, kind)


def _against(model: LadderModel, expected: Sequence[LadderIoPoint]) -> Iterator[Problem]:
    def meaning(point: LadderIoPoint) -> tuple[str, str, int, bool]:
        return point.type, point.direction, point.address, point.is_actuator

    wanted = {point.tag: point for point in expected}
    for index, point in enumerate(model.io):
        other = wanted.pop(point.tag, None)
        if other is None:
            message = f"{point.tag} is not in the I/O map."
        elif meaning(other) != meaning(point):
            message = f"{point.tag} differs from the I/O map ({other.type}, {other.location})."
        else:
            continue
        yield Problem(code="io_mismatch", message=message, path=f"io[{index}]")
    for tag in wanted:
        yield Problem(code="io_mismatch", message=f"{tag} is missing.", path="io")


def validate(model: LadderModel, io: Sequence[LadderIoPoint] | None = None) -> list[Problem]:
    """Every problem of the model (at most 50), in the order of the document."""
    checker = _Checker(model)
    checker.declare()
    if io is not None:
        checker.problems.extend(_against(model, io))
    checker.rungs()
    checker.ownership()
    return checker.problems[:MAX_PROBLEMS]
