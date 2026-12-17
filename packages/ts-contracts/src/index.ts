// Public surface of the generated API contract. Import types from here, not from openapi.d.ts.
import type { components, operations, paths } from "./openapi";

export type { components, operations, paths };

export type Schemas = components["schemas"];

/** The canonical error envelope (docs/specs/api-conventions.md §3). */
export type ErrorResponse = Schemas["ErrorResponse"];
export type ErrorBody = Schemas["ErrorBody"];
export type ErrorCode = Schemas["ErrorCode"];

export type HealthResponse = Schemas["HealthResponse"];

/** `toolchain.v1` (docs/specs/toolchain.md). */
export type CompileRequest = Schemas["CompileRequest"];
export type CompileResult = Schemas["CompileResult"];
export type CompilerName = Schemas["CompilerName"];
export type Diagnostic = Schemas["Diagnostic"];
export type DiagnosticSeverity = Diagnostic["severity"];
export type ToolchainComponent = Schemas["ToolchainComponent"];
export type ToolchainInfo = Schemas["ToolchainInfo"];
