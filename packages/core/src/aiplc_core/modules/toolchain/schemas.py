"""Request and response bodies of ``toolchain.v1``.

Class names are the OpenAPI component names: renaming one changes the published contract.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from aiplc_plc.diagnostics import Diagnostic


class CompileRequest(BaseModel):
    source: str = Field(
        description="The whole Structured Text program as one file, at most 64 KiB in UTF-8.",
        examples=["PROGRAM main\n  VAR a : INT; END_VAR\n  a := a + 1;\nEND_PROGRAM\n"],
    )


class CompilerName(BaseModel):
    name: str = Field(examples=["strucpp"])
    version: str = Field(examples=["1.0.0"])


class CompileResult(BaseModel):
    ok: bool = Field(description="True when the program compiled; it may still carry warnings.")
    diagnostics: list[Diagnostic] = Field(
        description="Errors and warnings in the compiler's order, messages unchanged."
    )
    compiler: CompilerName
    duration_ms: int = Field(ge=0, description="Wall-clock time, sandbox start included.")


class ToolchainComponent(BaseModel):
    name: str
    version: str
    image: str = Field(description="The pinned container image.")


class ToolchainInfo(BaseModel):
    compiler: ToolchainComponent
    runtime: ToolchainComponent
