"""Every reference export against the official PLCopen TC6 schema (B8 Definition of Done 2).

The schema has no licence that allows us to publish it, so it is not in this repository:
``make tc6-schema`` downloads it and checks its hash. Without the file these tests are skipped on a
developer's machine and fail in CI.
"""

from __future__ import annotations

import os
from functools import cache

import pytest
import xmlschema

from aiplc_ladder.export import NAMESPACE, PlcopenXmlExporter

from .samples import ROOT, SAVED_AT, every_program, golden_files, header
from .test_reader import program

SCHEMA = ROOT / "var" / "tc6" / "tc6_xml_v201.xsd"
#: The published schema is TC6 2.01; the export uses the namespace of 2.0, as CODESYS does.
SCHEMA_NAMESPACE = "http://www.plcopen.org/xml/tc6_0201"
IN_CI = os.environ.get("CI", "").lower() == "true"

pytestmark = pytest.mark.skipif(
    not SCHEMA.is_file() and not IN_CI, reason="no TC6 schema: run `make tc6-schema`"
)


@cache
def schema() -> xmlschema.XMLSchema:
    assert SCHEMA.is_file(), "CI must download the TC6 schema (make tc6-schema)"
    return xmlschema.XMLSchema(str(SCHEMA), allow="local")


def problems(document: bytes) -> list[str]:
    text = document.decode()
    assert text.count(f'"{NAMESPACE}"') == 1
    published = text.replace(f'"{NAMESPACE}"', f'"{SCHEMA_NAMESPACE}"')
    return [str(error.reason) for error in schema().iter_errors(published)]


@pytest.mark.parametrize("name", [n for n in golden_files() if n.endswith(".xml")])
def test_the_reference_exports_are_valid(name: str) -> None:
    assert problems(golden_files()[name]) == []


def test_every_program_in_the_repository_exports_valid_xml() -> None:
    for name, source in every_program().items():
        document = PlcopenXmlExporter().export(source, header(), saved_at=SAVED_AT)
        assert problems(document) == [], name


def test_every_construct_the_exporter_writes_is_valid() -> None:
    before = (
        "FUNCTION_BLOCK fb\nVAR_INPUT a : BOOL; END_VAR\nVAR_OUTPUT b : BOOL; END_VAR\n"
        "VAR_IN_OUT c : INT; END_VAR\nVAR_TEMP d : INT; END_VAR\nb := a;\nEND_FUNCTION_BLOCK\n"
        "FUNCTION f : REAL\nVAR_INPUT a : LREAL; END_VAR\nf := 1.0;\nEND_FUNCTION\n"
    )
    declarations = (
        "a : ARRAY[0..3, -1..2] OF STRING[8]; s : STRING := 'x'; w : WSTRING; d : DATE; t : TOD;\n"
        "x : fb; y : TON; z : TIME := T#1s; q : LWORD := 16#FF;\nEND_VAR\n"
        "VAR CONSTANT k : INT := 3; END_VAR VAR RETAIN r : INT; END_VAR\n"
        "VAR PERSISTENT p : INT; END_VAR VAR NON_RETAIN n : INT;"
    )
    source = program(declarations, "", before)
    document = PlcopenXmlExporter().export(source, header(), saved_at=SAVED_AT)
    assert problems(document) == []


def test_the_schema_finds_a_mistake() -> None:
    document = golden_files()["motor-start-stop.st.plcopen.xml"]
    assert problems(document.replace(b"<BOOL />", b"<BOOLEAN />", 1)) != []
