"""Compile a ladder model to Structured Text (``ladder-model.md`` section 4).

A pure function: the same model always gives the same bytes. Every rung becomes one group of
statements under its comment, and the source map says which lines belong to which rung.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Iterator
from dataclasses import dataclass

from aiplc_ladder import st_block
from aiplc_ladder.errors import LadderInvalidError, Problem
from aiplc_ladder.models import (
    Block,
    Coil,
    Compare,
    Contact,
    LadderModel,
    Logic,
    LogicRung,
    Move,
    Output,
    Parallel,
    Series,
    StRung,
    Timer,
    UpCounter,
    blocks,
)
from aiplc_ladder.validator import validate

MAX_SOURCE_BYTES = 64 * 1024
LINE_WIDTH = 96
#: Holds the power of a rung with a coil and other outputs. No tag can start with an underscore.
POWER = "_POWER"


@dataclass(frozen=True)
class RungLines:
    """The lines of one rung in the ST, from 1, inclusive."""

    rung: str
    start_line: int
    end_line: int


@dataclass(frozen=True)
class CompiledLadder:
    source: str
    source_map: tuple[RungLines, ...]


def comment_text(text: str) -> str:
    """``text`` on one line, without anything that starts or ends an ST comment."""
    printable = "".join(" " if unicodedata.category(c)[0] in "CZ" else c for c in text)
    return " ".join(printable.split()).replace("(*", "( *").replace("*)", "* )")


def comment(text: str) -> str:
    """``text`` as an ST comment that it cannot end, whatever it contains."""
    return f"(* {comment_text(text)} *)"


# --- Conditions ---------------------------------------------------------------------------------


def _time(value: int | str) -> str:
    """A literal, or the name of a time."""
    return value if isinstance(value, str) else f"T#{value}ms"


def _compare(compare: Compare) -> str:
    right = _time(compare.right) if compare.left.endswith(".ET") else str(compare.right)
    return f"{compare.left} {compare.op} {right}"


def _terms(logic: Logic, *, inside: str) -> list[str]:
    """The operands of an AND (``inside="series"``) or an OR, without needless nesting."""
    match logic:
        case Series(items=items) | Parallel(items=items):
            if len(items) == 1:
                return _terms(items[0], inside=inside)
            if logic.type == inside:
                return [term for item in items for term in _terms(item, inside=inside)]
            return [f"({_expression(logic)})"]
        case Contact(type="no", tag=tag):
            return [tag]
        case Contact(tag=tag):
            return [f"NOT {tag}"]
        case Compare():
            return [_compare(logic)]


def _parts(logic: Logic) -> tuple[list[str], str]:
    """The outermost operands of the conditions and the operator between them."""
    while isinstance(logic, Series | Parallel) and len(logic.items) == 1:
        logic = logic.items[0]
    if isinstance(logic, Parallel):
        return _terms(logic, inside="parallel"), "OR"
    return _terms(logic, inside="series"), "AND"


def _expression(logic: Logic) -> str:
    terms, operator = _parts(logic)
    return f" {operator} ".join(terms)


# --- Statements ---------------------------------------------------------------------------------


def _statement(before: str, logic: Logic, after: str, indent: str = "  ") -> list[str]:
    """``before`` + the conditions + ``after``, one operand per line when it is too long."""
    terms, operator = _parts(logic)
    line = f"{indent}{before}{f' {operator} '.join(terms)}{after}"
    if len(line) <= LINE_WIDTH or len(terms) == 1:
        return [line]
    lines = [f"{indent}{before}{terms[0]}"]
    lines += [f"{indent}  {operator} {term}" for term in terms[1:]]
    lines[-1] += after
    return lines


def _block(block: Block, logic: Logic) -> list[str]:
    if isinstance(block, Timer):
        return _statement(f"{block.name}(IN := ", logic, f", PT := {_time(block.preset_ms)});")
    if isinstance(block, UpCounter):
        count, second, conditions = "CU", "R", block.reset
    else:
        count, second, conditions = "CD", "LD", block.load
    whole = (
        f"  {block.name}({count} := {_expression(logic)}, {second} := {_expression(conditions)}, "
        f"PV := {block.preset});"
    )
    if len(whole) <= LINE_WIDTH:
        return [whole]
    return [
        *_statement(f"{block.name}({count} := ", logic, ","),
        *_statement(f"{second} := ", conditions, ",", "    "),
        f"    PV := {block.preset});",
    ]


def _action(output: Output) -> str:
    if isinstance(output, Move):
        return f"{output.tag} := {output.value};"
    return f"{output.tag} := {'TRUE' if output.type == 'set' else 'FALSE'};"


def _outputs(outputs: list[Output], logic: Logic | None, *, store: bool) -> list[str]:
    if logic is None:
        return [f"  {_action(output)}" for output in outputs]
    lines: list[str] = []
    if store:
        lines += _statement(f"{POWER} := ", logic, ";")
        logic = _POWER_CONTACT
    position = 0
    while position < len(outputs):
        output = outputs[position]
        if _is_coil(output):
            lines += _statement(f"{output.tag} := ", logic, ";")
            position += 1
            continue
        lines += _statement("IF ", logic, " THEN")
        while position < len(outputs) and not _is_coil(outputs[position]):
            lines.append(f"    {_action(outputs[position])}")
            position += 1
        lines.append("  END_IF;")
    return lines


def _is_coil(output: Output) -> bool:
    return isinstance(output, Coil) and output.type == "coil"


def _stores_power(rung: LogicRung) -> bool:
    """Whether an output could change the rung's own conditions before the next output.

    A block's ``Q`` cannot change within the rung, and an ``IF`` evaluates its conditions once.
    """
    return (
        rung.logic is not None
        and rung.block is None
        and len(rung.outputs) > 1
        and any(_is_coil(output) for output in rung.outputs)
    )


_POWER_CONTACT = Contact.model_construct(type="no", tag=POWER)


def _rung(rung: LogicRung | StRung) -> Iterator[str]:
    yield f"  {comment(f'{rung.id}: {rung.comment}')}"
    if isinstance(rung, StRung):
        for assignment in st_block.parse(rung.st):
            yield f"  {st_block.render_assignment(assignment)}"
        return
    logic, store = rung.logic, _stores_power(rung)
    if rung.block is not None and logic is not None:
        yield from _block(rung.block, logic)
        logic = Contact(type="no", tag=f"{rung.block.name}.Q")
    yield from _outputs(rung.outputs, logic, store=store)


# --- Program ------------------------------------------------------------------------------------


def _times(model: LadderModel) -> Iterator[str]:
    if not model.times:
        return
    yield "  VAR CONSTANT"
    for time in model.times:
        line = f"    {time.name} : TIME := {_time(time.value_ms)};"
        yield f"{line}  {comment(time.description)}" if time.description else line
    yield "  END_VAR"


def _declarations(model: LadderModel) -> Iterator[str]:
    for point in model.io:
        line = f"    {point.tag} AT {point.location} : {point.type};"
        yield f"{line}  {comment(point.description)}" if point.description else line
    for variable in model.variables:
        initial = "" if variable.initial is None else f" := {str(variable.initial).upper()}"
        line = f"    {variable.name} : {variable.type}{initial};"
        yield f"{line}  {comment(variable.description)}" if variable.description else line
    for _, _, block in blocks(model):
        yield f"    {block.name} : {block.type.upper()};"
    if any(isinstance(rung, LogicRung) and _stores_power(rung) for rung in model.rungs):
        yield f"    {POWER} : BOOL;"


def compile_ladder(model: LadderModel) -> CompiledLadder:
    """The ST of a valid model. Raises :class:`LadderInvalidError` when it has problems."""
    problems = validate(model)
    if problems:
        raise LadderInvalidError(problems)
    lines = [
        comment(f"Compiled from the ladder model {model.name} (ladder.v1)."),
        f"PROGRAM {model.name}",
        *_times(model),
        "  VAR",
        *_declarations(model),
        "  END_VAR",
    ]
    source_map: list[RungLines] = []
    for rung in model.rungs:
        lines.append("")
        start = len(lines) + 1
        lines.extend(_rung(rung))
        source_map.append(RungLines(rung.id, start, len(lines)))
    lines += [
        "END_PROGRAM",
        "",
        "CONFIGURATION Config0",
        "  RESOURCE Res0 ON PLC",
        "    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);",
        f"    PROGRAM main_inst WITH main_task : {model.name};",
        "  END_RESOURCE",
        "END_CONFIGURATION",
        "",
    ]
    source = "\n".join(lines)
    if len(source.encode()) > MAX_SOURCE_BYTES:
        raise LadderInvalidError(
            [
                Problem(
                    code="too_large",
                    message=f"The compiled ST is larger than {MAX_SOURCE_BYTES // 1024} KiB.",
                    path="rungs",
                )
            ]
        )
    return CompiledLadder(source=source, source_map=tuple(source_map))
