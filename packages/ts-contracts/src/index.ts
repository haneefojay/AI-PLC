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

/** `plants.v1` (docs/specs/plants.md) and the plant format (docs/specs/plant-format.md). */
export type PlantList = Schemas["PlantList"];
export type PlantSummary = Schemas["PlantSummary"];
export type ScenarioSummary = Schemas["ScenarioSummary"];
export type PlantDetail = Schemas["PlantDetail"];
export type PlantSpec = Schemas["PlantSpec"];
export type IoPoint = Schemas["IoPoint"];
export type IoScale = Schemas["Scale"];
export type PlantComponent = PlantSpec["components"][number];
export type PlantFault = PlantSpec["faults"][number];
export type Scenario = Schemas["Scenario"];
export type ScenarioAction = Scenario["actions"][number];
export type AssertionSpec = Schemas["AssertionSpec"];
export type Interlock = Schemas["Interlock"];
export type Diagram = Schemas["Diagram"];
export type DiagramItem = Schemas["DiagramItem"];
export type DiagramSymbol = DiagramItem["symbol"];
export type DiagramLink = Schemas["DiagramLink"];
export type AppliedSafetyRule = Schemas["AppliedSafetyRule"];

/** `trace.v1` (docs/specs/trace-format.md). */
export type Trace = Schemas["Trace"];
export type TraceSignal = Schemas["TraceSignal"];
export type TraceEvent = Trace["events"][number];
export type ActionEvent = Schemas["ActionEvent"];
export type FaultEvent = Schemas["FaultEvent"];
export type AssertionResult = Schemas["AssertionResult"];
export type TraceFailure = Schemas["TraceFailure"];
export type Provenance = Schemas["Provenance"];
