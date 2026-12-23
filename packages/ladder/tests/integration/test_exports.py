"""The exported files on the real, pinned compiler (``-m integration``; docs/specs/export.md)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from functools import partial
from typing import Literal

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_ladder.export import read_program, rebuild
from aiplc_ladder.export.reader import ElementaryType
from aiplc_plc.compiler import CompiledProgram, CompilerService
from aiplc_plc.sandbox import DockerContainerRunner

from ..export.samples import PLANTS, checklist_steps, reference, st, xml

pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def compiler() -> CompilerService:
    settings = Settings()
    service = CompilerService(
        DockerContainerRunner(settings.docker_binary),
        image=settings.compiler_image,
        timeout_seconds=settings.compile_timeout_seconds,
    )
    service.warm_up()  # the first compile on a fresh machine can pass the compile limit
    return service


def compiled(compiler: CompilerService, source: str) -> dict[str, str]:
    program = compiler.compile_for_runtime(source)
    assert isinstance(program, CompiledProgram), program.diagnostics
    # The code the runtime builds. Line directives and maps follow the text, which has a header.
    return {
        name: "\n".join(line for line in text.splitlines() if not line.startswith("#line"))
        for name, text in program.files.items()
        if name.endswith((".cpp", ".hpp"))
    }


@pytest.mark.parametrize("kind", ["st", "ladder"])
@pytest.mark.parametrize("plant_id", PLANTS)
def test_both_exports_compile_to_the_code_of_the_saved_program(
    compiler: CompilerService, plant_id: str, kind: Literal["st", "ladder"]
) -> None:
    source, document = reference(plant_id, kind), xml(plant_id, kind)
    program = read_program(source)
    addresses = {v.name: v.address for p in program.pous for v in p.variables() if v.address}
    with ThreadPoolExecutor(max_workers=4) as pool:
        saved, exported_st, exported_xml, unlinked = pool.map(
            partial(compiled, compiler),
            [
                source,
                st(plant_id, kind).decode(),
                # The XML with its addresses and task put back is the same machine.
                rebuild(document, addresses=addresses, configuration=program.configuration),
                # As exported, without addresses, it still compiles.
                rebuild(document, configuration=program.configuration),
            ],
        )
    assert exported_st == saved
    assert exported_xml == saved
    assert unlinked != saved


@pytest.mark.parametrize("kind", ["st", "ladder"])
@pytest.mark.parametrize("plant_id", PLANTS)
def test_the_codesys_checklist_holds_for_the_exported_logic(
    compiler: CompilerService, plant_id: str, kind: Literal["st", "ladder"]
) -> None:
    """The simulation tables of docs/evaluation/codesys-import.md, run on the XML's own logic."""
    source = rebuild(xml(plant_id, kind))
    [program] = read_program(reference(plant_id, kind)).pous
    outputs = {
        variable.name: isinstance(variable.type, ElementaryType) and variable.type.name == "BOOL"
        for variable in program.variables()
        if variable.address and variable.address.startswith("%Q")
    }
    assert outputs
    lines = [f"TEST 'checklist'\nVAR p : {program.name}; END_VAR"]
    for _, given, wait_s, expected in checklist_steps(program.name):
        lines += [f"p.{tag} := {str(value).upper()};" for tag, value in given.items()]
        lines += ["p(); ADVANCE_TIME(T#100ms);"] * (wait_s * 10)  # not allowed in a loop
        for tag, is_bool in outputs.items():
            value = str(expected.get(tag, False if is_bool else 0)).upper()
            lines.append(
                f"ASSERT_{value}(p.{tag});" if is_bool else f"ASSERT_EQ(p.{tag}, {value});"
            )
    report = compiler.run_tests(source, "\n".join([*lines, "END_TEST\n"]))
    assert report.passed, report
