"""The PLCopen XML export (TC6), with Structured Text bodies and no I/O addresses.

``PlcopenXmlExporter.export`` builds the document with an XML library, reads it back and compares it
with the saved source before anything is returned (``export.md`` section 4).
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from collections.abc import Iterator, Mapping
from datetime import UTC, datetime

from aiplc_ladder.compiler import comment_text
from aiplc_ladder.export.check import check_export
from aiplc_ladder.export.header import (
    ExportHeader,
    IoMeaning,
    block,
    opening,
    table,
    width_note,
    wrapped,
)
from aiplc_ladder.export.reader import (
    ArrayType,
    DataType,
    DerivedType,
    ElementaryType,
    Pou,
    Section,
    SourceProgram,
    Variable,
    read_program,
)
from aiplc_ladder.reserved import KEYWORDS

#: TC6 2.0, the version CODESYS and TwinCAT write. The published schema is 2.01 (``tc6_0201``).
NAMESPACE = "http://www.plcopen.org/xml/tc6_0200"
XHTML = "http://www.w3.org/1999/xhtml"
PRODUCT = "Zoralogic"
FORMAT_VERSION = "export.v1"

_LISTS = {
    "local": "localVars",
    "temp": "tempVars",
    "input": "inputVars",
    "output": "outputVars",
    "in_out": "inOutVars",
}
_QUALIFIERS = {
    "CONSTANT": "constant",
    "RETAIN": "retain",
    "NON_RETAIN": "nonretain",
    "PERSISTENT": "persistent",
}

NOT_THE_SAME_CONTROLLER = (
    "The result above is for the OpenPLC runtime. Another controller can behave differently, so "
    "test the program again there."
)
LINK_NOTE = (
    "LINK EVERY POINT BEFORE USE. No variable is linked to an input or output. A variable that is "
    "not linked keeps its initial value, which is FALSE or 0 unless its declaration says otherwise."
)
STOP_NOTE = (
    "Check every stop and safety input first: while it is not linked, it can read as if nobody "
    "pressed it."
)


def _formatted(parent: ET.Element, tag: str, text: str) -> None:
    ET.SubElement(ET.SubElement(parent, tag), "xhtml", xmlns=XHTML).text = text


def _type(parent: ET.Element, kind: DataType) -> None:
    match kind:
        case ElementaryType(name="STRING" | "WSTRING" as name, length=length):
            element = ET.SubElement(parent, name.lower())
            if length is not None:
                element.set("length", length)
        case ElementaryType(name=name):
            ET.SubElement(parent, name)
        case DerivedType(name=name):
            ET.SubElement(parent, "derived", name=name)
        case ArrayType(dimensions=dimensions, base=base):
            element = ET.SubElement(parent, "array")
            for lower, upper in dimensions:
                ET.SubElement(element, "dimension", lower=lower, upper=upper)
            _type(ET.SubElement(element, "baseType"), base)


def _direction(address: str) -> str:
    return "Input" if address[1] == "I" else "Output"


class _Document:
    def __init__(self, source: str, header: ExportHeader, io: Mapping[str, IoMeaning]) -> None:
        self.program: SourceProgram = read_program(source)
        self.width_note = width_note(source)
        self.header = header
        self.io = io

    # --- texts --------------------------------------------------------------------------------

    def points(self) -> Iterator[tuple[Pou, Variable, str]]:
        for pou in self.program.pous:
            for variable in pou.variables():
                if variable.address is not None:
                    yield pou, variable, variable.address

    def meaning(self, variable: Variable, address: str) -> str:
        known = self.io.get(address)
        return known.text() if known else "; ".join(variable.comments)

    def documentation(self, variable: Variable) -> str:
        """One line: some tools write it as a ``//`` comment, which a line break would end."""
        if variable.address is None:
            return comment_text(" | ".join(variable.comments))
        verb = "verified at" if self.header.result == "passed" else "saved with the address"
        parts = [f"{_direction(variable.address)}, {verb} {variable.address}, not linked"]
        meaning = self.meaning(variable, variable.address)
        parts += [meaning] if meaning else []
        parts += [comment for comment in variable.comments if comment not in meaning]
        return comment_text(" | ".join(parts))

    def notes(self) -> Iterator[str]:
        """The header lines that only this format needs."""
        if self.header.result != "not_verified":
            yield from wrapped(NOT_THE_SAME_CONTROLLER)
            yield ""
        yield "This file differs from the saved program in two ways only:"
        yield from wrapped(
            "1. The I/O addresses are removed. The table below has them.", first="  ", rest="     "
        )
        tasks = [
            f"{name} every {interval}" if interval else f"{name} without an interval"
            for name, interval in self.program.tasks
        ]
        had = f"The saved program has the task {', '.join(tasks)}." if tasks else "It had no task."
        yield from wrapped(
            f"2. The CONFIGURATION is removed. {had} Assign this one to a task of your own.",
            first="  ",
            rest="     ",
        )
        yield from self.width_note
        points = list(self.points())
        if points:
            yield ""
            yield from wrapped(LINK_NOTE)
            yield from wrapped(STOP_NOTE)
            for _, variable, address in points:
                known = self.io.get(address)
                if known and known.estop:
                    yield from wrapped(self.estop(variable, known), first="  ", rest="  ")
            yield ""
            address_title = (
                "Verified address" if self.header.result == "passed" else "Saved address"
            )
            yield from table(
                [
                    ("Variable", "Direction", "Type", address_title, "Meaning"),
                    *(
                        (
                            variable.name,
                            _direction(address),
                            variable.type.name if isinstance(variable.type, ElementaryType) else "",
                            address,
                            self.meaning(variable, address),
                        )
                        for _, variable, address in points
                    ),
                ]
            )
        if reserved := self.reserved():
            yield ""
            yield from wrapped(
                f"These names are IEC 61131-3 keywords, which other tools may refuse: "
                f"{', '.join(reserved)}."
            )

    @staticmethod
    def estop(variable: Variable, known: IoMeaning) -> str:
        if known.contact == "normally_closed":
            return (
                f"{variable.name} is an emergency stop that reads FALSE while pressed. Not linked, "
                "it reads as pressed."
            )
        return (
            f"{variable.name} is an emergency stop that reads TRUE while pressed. NOT LINKED, IT "
            "READS AS NOT PRESSED, and nothing will show that it is missing."
        )

    def reserved(self) -> list[str]:
        names = [
            name
            for pou in self.program.pous
            for name in (pou.name, *(variable.name for variable in pou.variables()))
        ]
        return list(dict.fromkeys(name for name in names if name.upper() in KEYWORDS))

    # --- elements -----------------------------------------------------------------------------

    def build(self, saved_at: datetime) -> ET.Element:
        moment = saved_at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        title = comment_text(self.header.title)
        status = comment_text(f"{self.header.draft_label}. {self.header.summary}")
        project = ET.Element("project", xmlns=NAMESPACE)
        ET.SubElement(
            project,
            "fileHeader",
            companyName=PRODUCT,
            productName=PRODUCT,
            productVersion=FORMAT_VERSION,
            creationDateTime=moment,
            contentDescription=status,
        )
        content = ET.SubElement(
            project, "contentHeader", name=title, modificationDateTime=moment, language="en"
        )
        ET.SubElement(content, "Comment").text = status
        coordinates = ET.SubElement(content, "coordinateInfo")
        for language in ("fbd", "ld", "sfc"):
            ET.SubElement(ET.SubElement(coordinates, language), "scaling", x="1", y="1")
        types = ET.SubElement(project, "types")
        ET.SubElement(types, "dataTypes")
        pous = ET.SubElement(types, "pous")
        main = next(pou for pou in self.program.pous if pou.type == "program")
        for pou in self.program.pous:
            self.pou(pous, pou, main=pou is main)
        ET.SubElement(ET.SubElement(project, "instances"), "configurations")
        return project

    def pou(self, parent: ET.Element, pou: Pou, *, main: bool) -> None:
        element = ET.SubElement(parent, "pou", name=pou.name, pouType=pou.type)
        interface = ET.SubElement(element, "interface")
        if pou.return_type is not None:
            _type(ET.SubElement(interface, "returnType"), pou.return_type)
        for section in pou.sections:
            self.section(interface, section)
        top = [block([*opening(self.header), "", *self.notes()])] if main else []
        text = "\n".join([*top, *pou.preamble, *([pou.body] if pou.body else [])])
        _formatted(ET.SubElement(element, "body"), "ST", text)

    def section(self, parent: ET.Element, section: Section) -> None:
        attributes = {_QUALIFIERS[qualifier]: "true" for qualifier in section.qualifiers}
        variables = ET.SubElement(parent, _LISTS[section.kind], attributes)
        for variable in section.variables:
            element = ET.SubElement(variables, "variable", name=variable.name)
            _type(ET.SubElement(element, "type"), variable.type)
            if variable.initial is not None:
                value = ET.SubElement(element, "initialValue")
                ET.SubElement(value, "simpleValue", value=variable.initial)
            if text := self.documentation(variable):
                _formatted(element, "documentation", text)


class PlcopenXmlExporter:
    def export(
        self,
        source: str,
        header: ExportHeader,
        *,
        saved_at: datetime,
        io: Mapping[str, IoMeaning] | None = None,
    ) -> bytes:
        """The XML of ``source``. ``io`` maps addresses (``%IX0.0``) to their meanings.

        Raises :class:`ExportRefusedError` when the program has no such export, and
        :class:`ExportCheckError` when the result is not the saved program.
        """
        project = _Document(source, header, io or {}).build(saved_at)
        ET.indent(project)
        text = ET.tostring(project, encoding="unicode")
        document = f'<?xml version="1.0" encoding="utf-8"?>\n{text}\n'.encode()
        check_export(document, source)
        return document
