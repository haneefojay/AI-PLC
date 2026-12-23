"""Prove that an exported document is the saved program (``export.md`` section 4).

``rebuild`` turns the finished XML into Structured Text again, and ``significant`` reduces a program
to the tokens that decide what it does. Only the tokenizer is shared with the reader that built the
document, so a declaration the reader misread shows up as a difference.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from collections.abc import Iterator, Mapping

from aiplc_ladder.export.tokens import Kind, Token, scan

XHTML = "{http://www.w3.org/1999/xhtml}xhtml"
_LISTS = {
    "localVars": "VAR",
    "tempVars": "VAR_TEMP",
    "inputVars": "VAR_INPUT",
    "outputVars": "VAR_OUTPUT",
    "inOutVars": "VAR_IN_OUT",
}
_POUS = {"program": "PROGRAM", "functionBlock": "FUNCTION_BLOCK", "function": "FUNCTION"}
_QUALIFIERS = {
    "constant": "CONSTANT",
    "nonretain": "NON_RETAIN",
    "persistent": "PERSISTENT",
    "retain": "RETAIN",
}
_ALIASES = {"DATE_AND_TIME": "DT", "TIME_OF_DAY": "TOD"}


class ExportCheckError(RuntimeError):
    """The export is not the saved program: a defect of ours. The file must not be sent."""


# --- From XML to Structured Text ----------------------------------------------------------------


def _name(element: ET.Element) -> str:
    return element.tag.rpartition("}")[2]


def _child(element: ET.Element, name: str) -> ET.Element | None:
    return next((child for child in element if _name(child) == name), None)


def _need(element: ET.Element, name: str) -> ET.Element:
    child = _child(element, name)
    if child is None:
        raise ExportCheckError(f"<{_name(element)}> has no <{name}>.")
    return child


def _type(parent: ET.Element) -> str:
    element = parent[0]
    match _name(element):
        case "derived":
            return element.attrib["name"]
        case "string" | "wstring" as name:
            length = element.get("length")
            return name.upper() + (f"[{length}]" if length is not None else "")
        case "array":
            bounds = ", ".join(
                f"{child.attrib['lower']}..{child.attrib['upper']}"
                for child in element
                if _name(child) == "dimension"
            )
            return f"ARRAY[{bounds}] OF {_type(_need(element, 'baseType'))}"
        case name:
            return name


def _section(element: ET.Element, addresses: Mapping[str, str]) -> Iterator[str]:
    qualifiers = [word for key, word in _QUALIFIERS.items() if element.get(key) == "true"]
    yield " ".join([_LISTS[_name(element)], *qualifiers])
    for variable in element:
        if "address" in variable.attrib:
            raise ExportCheckError(f"{variable.attrib['name']} still has an address.")
        name = variable.attrib["name"]
        located = f" AT {addresses[name]}" if name in addresses else ""
        value = _child(variable, "initialValue")
        initial = "" if value is None else f" := {value[0].attrib['value']}"
        yield f"{name}{located} : {_type(_need(variable, 'type'))}{initial};"
    yield "END_VAR"


def rebuild(
    document: bytes, *, addresses: Mapping[str, str] | None = None, configuration: str = ""
) -> str:
    """The Structured Text that ``document`` holds.

    ``addresses`` (variable to address) and ``configuration`` put back what the export removed, so
    that the result can be compiled and run again.
    """
    project = ET.fromstring(document)  # noqa: S314 - only ever reads what this package wrote
    lines: list[str] = []
    for pou in _need(_need(project, "types"), "pous"):
        keyword = _POUS[pou.attrib["pouType"]]
        interface = _need(pou, "interface")
        result = _child(interface, "returnType")
        returned = f" : {_type(result)}" if result is not None else ""
        lines.append(f"{keyword} {pou.attrib['name']}{returned}")
        for section in interface:
            if section is not result:
                lines += _section(section, addresses or {})
        text = _need(_need(pou, "body"), "ST").find(XHTML)
        lines += [(text.text or "") if text is not None else "", f"END_{keyword}"]
    return "\n".join([*lines, configuration, ""])


# --- What decides the behaviour -----------------------------------------------------------------


def _declaration(tokens: list[str]) -> Iterator[str]:
    """One declaration as one per name, with one spelling for each type."""
    colon = tokens.index(":") if ":" in tokens else len(tokens)
    names = [name for name in tokens[:colon] if name != ","]
    rest = [_ALIASES.get(token, token) for token in tokens[colon:]]
    for index, token in enumerate(rest[:-3]):
        if token in ("STRING", "WSTRING") and rest[index + 1] == "(" and rest[index + 3] == ")":
            rest[index + 1], rest[index + 3] = "[", "]"
    for name in names:
        yield from (name, *rest, ";")


def _variables(tokens: Iterator[Token]) -> Iterator[str]:
    """The declarations up to ``END_VAR`` without their addresses."""
    qualifiers: list[str] = []
    current: list[str] = []
    for token in tokens:
        if token.key == "END_VAR":
            yield from (*sorted(qualifiers), *current, "END_VAR")
            return
        if token.key in _QUALIFIERS.values() and not current:
            qualifiers.append(token.key)
        elif token.text == ";":
            yield from (*sorted(qualifiers), *_declaration(current))
            qualifiers, current = [], []
        elif token.kind is Kind.ADDRESS and current and current[-1] == "AT":
            current.pop()
        else:
            current.append(token.key)
    yield from current


def significant(source: str) -> list[str]:
    """The tokens of a program without comments, I/O addresses and ``CONFIGURATION``."""
    tokens = iter([t for t in scan(source).tokens if t.kind is not Kind.COMMENT])
    found: list[str] = []
    for token in tokens:
        if token.key == "CONFIGURATION":
            for skipped in tokens:
                if skipped.key == "END_CONFIGURATION":
                    break
            continue
        found.append(_ALIASES.get(token.key, token.key))
        if token.key in _LISTS.values():
            found += _variables(tokens)
    return found


def check_export(document: bytes, source: str) -> None:
    """Raise :class:`ExportCheckError` unless ``document`` holds exactly ``source``'s logic."""
    rebuilt = rebuild(document)
    if scan(rebuilt).refusals:
        raise ExportCheckError("The exported program cannot be read back.")
    saved, exported = significant(source), significant(rebuilt)
    if saved != exported:
        pairs = zip(saved, exported, strict=False)
        shorter = min(len(saved), len(exported))
        where = next((i for i, (a, b) in enumerate(pairs) if a != b), shorter)
        raise ExportCheckError(
            f"The exported program differs from the saved one at token {where}: "
            f"{' '.join(saved[where : where + 5])!r} became "
            f"{' '.join(exported[where : where + 5])!r}."
        )
