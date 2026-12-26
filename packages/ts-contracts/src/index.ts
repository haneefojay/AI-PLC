// Public surface of the generated API contracts. Import types from here, not from openapi.d.ts.
import type { components, operations, paths } from "./openapi";
import type { RunEventRunEventsV1 } from "./run-events";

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
export type PlantState = Schemas["PlantState"];
export type Propose = Schemas["Propose"];
export type ChangePlant = Schemas["ChangePlant"];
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
/** Equipment drawn for orientation only: it has no `ref`, so nothing can read a state for it. */
export type PassiveItem = Schemas["PassiveItem"];
export type DiagramSymbol = DiagramItem["symbol"];
export type DiagramLink = Schemas["DiagramLink"];
export type AppliedSafetyRule = Schemas["AppliedSafetyRule"];

/** `trace.v1` (docs/specs/trace-format.md). */
export type Trace = Schemas["Trace"];
export type InternalValues = Schemas["InternalValues"];
export type TraceSignal = Schemas["TraceSignal"];
export type TraceEvent = Trace["events"][number];
export type ActionEvent = Schemas["ActionEvent"];
export type FaultEvent = Schemas["FaultEvent"];
export type AssertionResult = Schemas["AssertionResult"];
export type TraceFailure = Schemas["TraceFailure"];
export type Provenance = Schemas["Provenance"];

/** `auth.v1` (docs/specs/auth.md). */
export type Me = Schemas["Me"];
export type UserInfo = Schemas["UserInfo"];
export type MembershipInfo = Schemas["MembershipInfo"];
export type OrganizationRef = Schemas["OrganizationRef"];
export type Role = Schemas["Role"];
export type SignInResponse = Schemas["SignInResponse"];
export type SessionInfo = Schemas["SessionInfo"];
export type MfaStatus = Schemas["MfaStatus"];
export type TotpSetupResponse = Schemas["TotpSetupResponse"];
export type RecoveryCodes = Schemas["RecoveryCodes"];

/** `organizations.v1` (docs/specs/organizations.md). */
export type Organization = Schemas["OrganizationOut"];
export type Member = Schemas["MemberOut"];
export type MemberPage = Schemas["MemberPage"];
export type Invitation = Schemas["InvitationOut"];
export type InvitationPage = Schemas["InvitationPage"];

/** `projects.v1` (docs/specs/projects.md). */
export type Project = Schemas["ProjectOut"];
export type ProjectPage = Schemas["ProjectPage"];
export type ProjectStatus = Schemas["ProjectStatus"];

/** `runs.v1` (docs/specs/runs.md): program versions and drafts, runs, reports and usage. */
export type ProgramVersion = Schemas["ProgramVersionOut"];
export type ProgramVersionSummary = Schemas["ProgramVersionSummary"];
export type ProgramPage = Schemas["ProgramPage"];
export type ProgramDraft = Schemas["ProgramDraftOut"];
export type ProgramDraftEnvelope = Schemas["ProgramDraftEnvelope"];
export type ProgramDraftPut = Schemas["ProgramDraftPut"];
export type Run = Schemas["RunOut"];
export type RunPage = Schemas["RunPage"];
export type RunStatus = Schemas["RunStatus"];
export type FailureCategory = Schemas["FailureCategory"];
export type RunCreate = Schemas["RunCreate"];
export type RunReport = Schemas["RunReport"];
export type ReportScenario = Schemas["ReportScenario"];
export type ReportAssertion = Schemas["ReportAssertion"];
export type ReportFailure = Schemas["ReportFailure"];
export type ReportSummary = Schemas["ReportSummary"];
export type RunUsage = Schemas["RunsUsage"];
export type Usage = Schemas["UsageOut"];

/** `ladder.v1` (docs/specs/ladder-model.md): the model, its problems and its compilation. */
export type LadderModel = Schemas["LadderModel-Output"];
export type LadderRung = LadderModel["rungs"][number];
export type LadderLogicRung = Extract<LadderRung, { kind: "logic" }>;
export type LadderLogic = NonNullable<LadderLogicRung["logic"]>;
export type LadderBlock = NonNullable<LadderLogicRung["block"]>;
export type LadderOutput = NonNullable<LadderLogicRung["outputs"]>[number];
export type LadderIoPoint = Schemas["LadderIoPoint"];
export type LadderProblem = Schemas["LadderProblem"];
export type LadderCompilation = Schemas["LadderCompilation"];
export type LadderSourceMap = LadderCompilation["source_map"];
export type ProgramLadder = Schemas["ProgramLadder"];

/** `io-spec.v1` (docs/specs/io-spec.md): the draft, its conversation and confirmed versions. */
export type SpecState = Schemas["State"];
export type SpecVersion = Schemas["Version"];
export type SpecTurn = Schemas["Turn"];
export type SpecStreamEvent = Schemas["Event"];
export type IoSpec = NonNullable<SpecState["draft"]>;

/** `agent.v1` (docs/specs/agent-tools.md): the rounds of an agent run. */
export type AgentRound = Schemas["Attempt"];
export type FailedCheck = Schemas["FailedCheck"];

/** `export.v1` (docs/specs/export.md): what an export says, and which formats a program has. */
export type ProgramExports = Schemas["ProgramExports"];
export type ExportFormat = Schemas["ExportFormat"];
export type ExportFormatInfo = Schemas["ExportFormatOut"];
export type ExportReason = Schemas["ExportReason"];
export type ExportVerification = Schemas["ExportVerification"];

/** `run-events.v1` (docs/specs/run-events.md), generated from schemas/run-event.schema.json. */
export type RunEvent = RunEventRunEventsV1;
export type RunEventType = RunEvent["type"];
export type RunEventOf<T extends RunEventType> = Extract<RunEvent, { type: T }>;

// --- benchmark.v1 (docs/specs/benchmark.md section 7) -------------------------------------------

export type BenchmarkComparison = Schemas["ConfigurationComparison"];
export type BenchmarkStatistics = Schemas["Statistics"];
export type BenchmarkSummary = Schemas["Summary"];
export type BenchmarkSummaryDetail = Schemas["SummaryDetail"];
export type BenchmarkSummaryItem = Schemas["SummaryItem"];
export type BenchmarkStage = Schemas["StageSummary"]["stage"];
export type BenchmarkRate = Schemas["Rate"];
export type BenchmarkPart = Schemas["Part"];

/** deploy.v1 */
export type Site = Schemas["SiteOut"];
export type Target = Schemas["TargetOut"];
export type TargetStatus = Schemas["TargetStatusOut"];
export type Deployment = Schemas["DeploymentOut"];
export type DeploymentDetail = Schemas["DeploymentDetail"];
export type ApprovalReview = Schemas["ApprovalReview"];
export type AuditEntry = Schemas["AuditEntry"];
