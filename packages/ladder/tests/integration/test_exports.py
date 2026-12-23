"""The exported files on the real, pinned compiler (``-m integration``; docs/specs/export.md)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from functools import partial
from typing import Literal

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_ladder.export import read_program, rebuild
from aiplc_plc.compiler import CompiledProgram, CompilerService
from aiplc_plc.sandbox import DockerContainerRunner

from ..export.samples import PLANTS, reference, st, xml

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
