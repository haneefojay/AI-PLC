"use client";

import type { ProgramVersion, ProgramVersionSummary, Project, Run } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArchiveIcon,
  BotIcon,
  CircleIcon,
  ClipboardListIcon,
  FileQuestionIcon,
  LockIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  WifiOffIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { PlantProposal } from "@/components/composer/plant-proposal";
import { useProposal } from "@/components/composer/use-proposal";
import { AgentPane } from "@/components/agent/agent-pane";
import { AgentRounds, ProgramExplanation } from "@/components/agent/agent-rounds";
import {
  budgetWords,
  confirmBlockedReason,
  NO_PLANT,
  specVersionLabel,
  stages,
  type Stage,
} from "@/components/agent/agent-view";
import { isConfirmed } from "@/components/agent/spec-model";
import { SpecTree } from "@/components/agent/spec-tree";
import {
  CentreSwitch,
  SpecConflictDialog,
  SpecToolbar,
  SpecView,
  useFocusOnShow,
  type CentreView,
} from "@/components/agent/spec-view";
import { StageBar } from "@/components/agent/stage-bar";
import { useAgentRun } from "@/components/agent/use-agent-run";
import { useSpec } from "@/components/agent/use-spec";
import {
  ConnectionIndicator,
  type ConnectionStatus,
} from "@/components/domain/connection-indicator";
import { DRAFT_LABEL_TEXT, DraftLabel } from "@/components/domain/draft-label";
import { unavailable } from "@/components/deploy/policy";
import { ScriptedLabel } from "@/components/domain/scripted-label";
import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { ExportDialog, ExportMenu } from "@/components/export/export-menu";
import { countDiagnostics } from "@/components/editor/diagnostics";
import { formatKiB } from "@/components/editor/format";
import { CompileAnnouncement, ProblemsList } from "@/components/editor/problems-list";
import {
  EditorSkeleton,
  type CursorPosition,
  type StEditorHandle,
} from "@/components/editor/st-editor";
import { useCompile } from "@/components/editor/use-compile";
import { statusBarCompile, toolbarBadge } from "@/components/playground/compile-summary";
import { readProgramFile } from "@/components/playground/open-file";
import { ShortcutsDialog, WORKSPACE_SHORTCUTS } from "@/components/playground/shortcuts-dialog";
import { ProjectNotFound } from "@/components/projects/project-not-found";
import { useMe } from "@/components/session/session";
import { AppShell } from "@/components/shell/app-shell";
import { StatusBar, StatusBarItem } from "@/components/shell/status-bar";
import { WORKSPACE_WIDE_ENOUGH_QUERY } from "@/components/shell/use-workspace-layout";
import {
  WorkspaceLayout,
  WorkspacePaneOpener,
  type WorkspacePanels,
} from "@/components/shell/workspace-layout";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isApiError, isNotFound } from "@/lib/api/errors";
import { benchQuery } from "@/lib/api/spec";
import { plantQuery, plantsQuery } from "@/lib/api/plants";
import { projectQuery } from "@/lib/api/projects";
import {
  isTerminal,
  programListQuery,
  programQuery,
  reportQuery,
  runListQuery,
  runQuery,
  saveProgram,
  usageQuery,
} from "@/lib/api/runs";
import { MAX_SOURCE_BYTES, sourceBytes, toolchainInfoQuery } from "@/lib/api/toolchain";
import { programLadderQuery, saveLadder } from "@/lib/api/ladder";
import { formatTime } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";
import { useOnlineStatus } from "@/lib/use-online-status";
import { isTypingTarget } from "@/lib/use-platform";
import { cn } from "@/lib/utils";

import { resultsFromLive, resultsFromReport, type AssertionResults } from "./assertion-results";
import { Crumbs } from "./crumbs";
import { CursorStore, useTraceCursor } from "./cursor-store";
import { DraftConflictDialog } from "./draft-conflict-dialog";
import { EvidenceDock, type DockTab } from "./evidence-dock";
import { LadderPane, LadderSkeleton, type PowerFlow } from "./ladder-pane";
import { LadderSelectionStore } from "./ladder-selection";
import { PlantChangedNote } from "./plant-changed-note";
import { EMPTY_LIVE_RUN } from "./live-run";
import { shortSha } from "./outcome";
import { NarrowProject, NarrowRun, PhoneProject, PhoneRun, plantLabel } from "./phone-views";
import { Group, ProgramPane } from "./program-pane";
import { RunBar, type RunAction } from "./run-bar";
import { RunLog } from "./run-log";
import {
  defaultScenario,
  failureAnnouncement,
  hasRealTimes,
  mergeLive,
  manualPlantId,
  politeAnnouncement,
  runDisabledReason,
  runProgramLabel,
  statusWords,
} from "./run-view";
import { RungStEditor } from "./rung-st-editor";
import { RunsPane } from "./runs-pane";
import { TracePanel, type TraceSource } from "./trace-panel";
import { useLadderEdits } from "./use-ladder-edits";
import { useProgramDraft, useAutosave } from "./use-program-draft";
import { useRunControl } from "./use-run-control";
import { useRunEvents } from "./use-run-events";
import { ReportPageLink, VerificationReport, type TraceTarget } from "./verification-report";
import { syncBadge, ViewSwitch, WorkspaceToolbar, type EditorView } from "./workspace-toolbar";

export function ProjectWorkspaceRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProjectWorkspace projectId={id} runId={null} />;
}

export function RunRoute({ params }: { params: Promise<{ id: string; run: string }> }) {
  const { id, run } = use(params);
  return <ProjectWorkspace projectId={id} runId={run} />;
}

/**
 * `/projects/[id]` (the workspace, design spec §13) and `/projects/[id]/runs/[run]` (the same
 * workspace with a run pinned, §13.9).
 */
export function ProjectWorkspace({
  projectId,
  runId,
}: {
  projectId: string;
  runId: string | null;
}) {
  const query = useQuery(projectQuery(projectId));
  const me = useMe().data;
  const wide = useMediaQuery(WORKSPACE_WIDE_ENOUGH_QUERY);
  const project = query.data;
  // Below 1024 px a read-only view. Once the workspace was shown it stays mounted and shows that
  // view itself, so the editor keeps its state when the window is made narrow and wide again.
  const [workspaceShown, setWorkspaceShown] = useState(false);
  if (wide && project && me && !workspaceShown) setWorkspaceShown(true);

  if (query.isError && !project) {
    return (
      <AppShell breadcrumb={<Crumbs project={null} runLabel={null} />}>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {isNotFound(query.error) ? (
            <ProjectNotFound />
          ) : (
            <div className="p-4">
              <ErrorState
                title="Could not load the project"
                error={query.error}
                onRetry={() => void query.refetch()}
                retrying={query.isFetching}
              />
            </div>
          )}
        </div>
      </AppShell>
    );
  }
  if (!project || !me) {
    return (
      <AppShell breadcrumb={<Crumbs project={null} runLabel={null} />}>
        <div
          className="flex min-h-0 flex-1 flex-col"
          aria-busy="true"
          aria-label="Loading the project"
        >
          <Skeleton className="m-2 h-9" />
          <EditorSkeleton />
        </div>
      </AppShell>
    );
  }
  if (!wide && !workspaceShown) {
    return runId ? (
      <PhoneRun project={project} runId={runId} />
    ) : (
      <PhoneProject project={project} />
    );
  }
  return (
    <Workspace
      project={project}
      runId={runId}
      userId={me.user.id}
      emailVerified={me.user.email_verified}
    />
  );
}

// --- plant choice, remembered per project in this browser -------------------------------------

/** The tabs of the run route (design spec §13.9, §15.1). */
type RunTab = "report" | "ladder" | "program";

/** "No plant" as this browser remembers it; never a plant's id (those are kebab-case). */
const NO_PLANT_CHOICE = "-";
const COMPOSE_CHOICE = ":compose";

function plantKey(projectId: string) {
  return `zoralogic-plant:${projectId}`;
}

function readPlant(projectId: string): string | null {
  try {
    return localStorage.getItem(plantKey(projectId));
  } catch {
    return null;
  }
}

function writePlant(projectId: string, plantId: string) {
  try {
    localStorage.setItem(plantKey(projectId), plantId);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

// --- the workspace ----------------------------------------------------------------------------

function Workspace({
  project,
  runId,
  userId,
  emailVerified,
}: {
  project: Project;
  runId: string | null;
  userId: string;
  emailVerified: boolean;
}) {
  const projectId = project.id;
  const archived = project.archived_at !== null;
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const online = useOnlineStatus();
  const [autosave, setAutosave] = useAutosave();

  // Versions and the latest one's text (the editor's fallback when there is no draft).
  const programs = useInfiniteQuery(programListQuery(projectId));
  const versions = useMemo(
    () => programs.data?.pages.flatMap((p) => p.items) ?? [],
    [programs.data],
  );
  const latestSummary = versions[0];
  const latestQuery = useQuery({
    ...programQuery(latestSummary?.id ?? ""),
    enabled: !!latestSummary,
  });
  const latest = programs.isPending
    ? undefined
    : !latestSummary
      ? null
      : latestQuery.data
        ? { id: latestQuery.data.id, source: latestQuery.data.source }
        : undefined;

  const draft = useProgramDraft({ projectId, userId, latest, readOnly: archived });
  const snap = draft.snapshot;
  const baseQuery = useQuery({
    ...programQuery(snap.baseProgramId ?? ""),
    enabled: !!snap.baseProgramId,
  });
  const base = baseQuery.data;
  useEffect(() => {
    if (base) draft.sync.knowBaseSource(base.id, base.source);
  }, [base, draft.sync]);

  // Runs: the pinned run, else the latest of the project.
  const runList = useInfiniteQuery(runListQuery(projectId, null));
  const latestRun = runList.data?.pages[0]?.items[0] ?? null;
  const shownId = runId ?? latestRun?.id ?? null;
  const runQ = useQuery({ ...runQuery(shownId ?? ""), enabled: !!shownId });
  const storedRun: Run | null = runQ.data ?? (runId ? null : latestRun);
  const shownRunReadAt = runQ.dataUpdatedAt;
  const terminal = storedRun ? isTerminal(storedRun.status) : true;
  const events = useRunEvents(storedRun, { enabled: !!storedRun && (!terminal || runId !== null) });
  const run = storedRun ? mergeLive(storedRun, events.live) : null;
  const reportQ = useQuery({ ...reportQuery(shownId ?? ""), enabled: !!storedRun && terminal });
  const report = reportQ.data;

  // The spec: its draft, conversation and confirmed versions (design spec §14).
  const spec = useSpec(userId, projectId);
  const specSnap = spec.snapshot;
  const specVersions = specSnap.server?.versions ?? [];

  const viewingId = runId ? null : searchParams.get("version");
  // A project without a program opens on its spec. Decided once: a program that arrives later, from
  // the agent, does not take the spec off the screen.
  const [centreChoice, setCentreChoice] = useState<CentreView | null>(() =>
    viewingId ? "program" : searchParams.get("view") === "spec" ? "spec" : null,
  );

  // Plant: the run's on the run route; else the spec draft's; else this browser's choice, else the
  // latest run's. Null is "No plant" (level 1), undefined is "not chosen".
  const plants = useQuery(plantsQuery);
  const [chosenPlant, setChosenPlant] = useState<string | null>(() => readPlant(projectId));
  const composing = !runId && chosenPlant === COMPOSE_CHOICE && !specSnap.plantId;
  const proposal = useProposal(projectId, composing, !archived, online);
  const [replaceProposal, setReplaceProposal] = useState<string | null>(null);
  const composed = storedRun?.verification_level === "composed_plant";
  const benchRun = composed || storedRun?.verification_level === "specification";
  const known = manualPlantId(
    runId ? null : chosenPlant,
    runId ? storedRun : latestRun,
    plants.data?.items,
  );
  // A plant with real process times is for manual runs only: it never becomes the spec's plant, and
  // the spec view keeps showing the spec's own.
  const realTimes = !runId && hasRealTimes(known, plants.data?.items);
  const plantChoice: string | null | undefined = composing
    ? null
    : realTimes && centreChoice !== "spec"
      ? known
      : !runId && (specSnap.draft || realTimes)
        ? specSnap.plantId
        : (runId ? benchRun : chosenPlant === NO_PLANT_CHOICE)
          ? null
          : (known ?? undefined);
  const plantId = plantChoice ?? null;
  // Level 1 has no plant, but the bench of the spec version has I/O, checks and scenarios.
  const lastVersion = specVersions.at(-1);
  const confirmed = isConfirmed(specSnap.draft, specSnap.plantId ?? null, specVersions);
  const matching =
    composing && confirmed && lastVersion && proposal.state?.spec_version_id === lastVersion.id
      ? proposal.state
      : null;
  const lockedPlant = matching?.status === "confirmed" ? matching.detail : null;
  const showRunBench =
    benchRun &&
    (!!runId ||
      !terminal ||
      (composing
        ? lockedPlant?.definition.id === storedRun.plant_id
        : !composed && lastVersion?.id === storedRun.spec_version_id));
  const benchVersion =
    plantChoice !== null
      ? null
      : showRunBench
        ? (storedRun.spec_version_id ?? null)
        : composing
          ? null
          : lastVersion?.plant_id === null
            ? lastVersion.id
            : null;
  const noPlantView =
    plantId || benchVersion || matching?.detail
      ? null
      : runId && storedRun && plants.data
        ? "This run has no plant view."
        : composing
          ? "Review the proposed plant in Spec."
          : plantChoice === null
            ? "No plant. The checks of your spec appear here once it is confirmed."
            : null;
  const plantQ = useQuery({ ...plantQuery(plantId ?? ""), enabled: !!plantId });
  const benchQ = useQuery({
    ...benchQuery(
      projectId,
      benchVersion ?? "",
      showRunBench && composed ? storedRun.plant_id : undefined,
    ),
    enabled: !!benchVersion,
  });
  const plant = plantId ? plantQ.data : benchVersion ? benchQ.data : (matching?.detail ?? null);
  const plantName = (id: string) => plantLabel(id, plants.data?.items);
  const versionOf = (id: string) => versions.find((v) => v.id === id)?.version;

  // The run on screen belongs to the plant shown: its results only then.
  const runMatchesPlant =
    !!run &&
    (benchRun ? showRunBench && !!benchVersion && plantChoice === null : run.plant_id === plantId);
  const results: AssertionResults | null = !runMatchesPlant
    ? null
    : report
      ? resultsFromReport(report)
      : !terminal
        ? resultsFromLive(events.live)
        : null;
  const scenarioIds = plant?.definition.scenarios.map((s) => s.id) ?? [];
  const scenariosTotal = run?.scenarios_total || scenarioIds.length;

  const usage = useQuery(usageQuery);
  const control = useRunControl({
    projectId,
    onVersionSaved: (version, kind) => draftSaved(version, kind),
    onStarted: (started) => {
      // An agent run is on the spec's plant, so that is the one to show again.
      if (realTimes && started.mode === "agent") {
        const stored = specSnap.plantId ?? NO_PLANT_CHOICE;
        setChosenPlant(stored);
        writePlant(projectId, stored);
      }
      if (runId) router.push(`/projects/${projectId}/runs/${started.id}`);
    },
  });

  /** The draft moves onto the version it was saved as. */
  const draftSaved = async (version: ProgramVersion, kind: "st" | "ladder") => {
    const saved = { id: version.id, source: version.source };
    // An edited ladder has a new ST, which replaces the old text. ST is what was typed.
    if (kind === "ladder" && ladderEdits.model) {
      draft.sync.loadVersion(saved);
      ladderEdits.discard();
    } else await draft.sync.versionSaved(saved);
  };

  const agentRun = useAgentRun(run, events.live, report);

  // --- centre: the spec, the editor or a read-only version --------------------------------------

  const againstId = viewingId ? searchParams.get("against") : null;
  const againstQ = useQuery({ ...programQuery(againstId ?? ""), enabled: !!againstId });
  if (centreChoice === null && !runId) {
    if (composing && !viewingId) setCentreChoice("spec");
    else if (versions.length || programs.isError || snap.source !== "") setCentreChoice("program");
    else if (!programs.isPending && snap.status !== "loading" && specSnap.status !== "loading")
      setCentreChoice(specSnap.status === "error" ? "program" : "spec");
  }
  const [programShown, setProgramShown] = useState(false);
  if (centreChoice === "program" && !programShown) setProgramShown(true);
  const [editingSpec, setEditingSpec] = useState(false);
  const [specVersionId, setSpecVersionId] = useState<string | null>(null);
  const reviewing = composing && !editingSpec && !specVersionId && confirmed;
  const plantBusy = proposal.dirty || !!proposal.job;
  const [specGroup, setSpecGroup] = useState<string | null>(null);
  const specGroupDone = useCallback(() => setSpecGroup(null), []);
  useFocusOnShow(specGroup, centreChoice === "spec" && specSnap.status === "ready", specGroupDone);
  const [rightChoice, setRightChoice] = useState<"agent" | "runs" | null>(null);
  const rightView = rightChoice ?? (runId && storedRun?.mode === "manual" ? "runs" : "agent");
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [askPlant, setAskPlant] = useState<string | null>(null);

  const showSpec = (group: string | null = null) => {
    if (runId) {
      router.push(`/projects/${projectId}?view=spec`);
      return;
    }
    setCentreChoice("spec");
    if (group) {
      setEditingSpec(composing);
      setSpecVersionId(null);
      setSpecGroup(group);
    }
  };
  const showProgram = () => setCentreChoice("program");
  const describe = () => {
    setRightChoice("agent");
    panelsRef.current?.open("right");
    // The pane, or its sheet, is on screen after the next paint.
    requestAnimationFrame(() => requestAnimationFrame(() => composerRef.current?.focus()));
  };

  const viewingQ = useQuery({ ...programQuery(viewingId ?? ""), enabled: !!viewingId });
  // The draft's version: a ladder program opens on its ladder, until a view is chosen. The chosen
  // view stays while the program is edited and saved, and not when another program is opened.
  const baseKind =
    base?.source_kind ?? versions.find((v) => v.id === snap.baseProgramId)?.source_kind;
  const hasLadder = baseKind === "ladder" && !!snap.baseProgramId;
  const ladderEdits = useLadderEdits(userId, projectId, hasLadder ? snap.baseProgramId : null);
  const [viewChoice, setView] = useState<EditorView | null>(null);
  const view: EditorView =
    viewChoice === "ladder" || viewChoice === null ? (hasLadder ? "ladder" : "edit") : viewChoice;
  /** The view of the read-only version `id`; its ladder when it has one, unless comparing. */
  const [versionChoice, setVersionChoice] = useState<{ id: string; view: EditorView } | null>(null);
  const viewingLadder = viewingQ.data?.source_kind === "ladder" && !againstId;
  const versionView: EditorView = !viewingLadder
    ? "edit"
    : versionChoice?.id === viewingId
      ? versionChoice.view
      : "ladder";
  const ladderSelection = useMemo(() => new LadderSelectionStore(), []);
  const [diffAgainst, setDiffAgainst] = useState<string | null>(null);
  const diffId = diffAgainst ?? snap.baseProgramId ?? latestSummary?.id ?? null;
  const diffQ = useQuery({ ...programQuery(diffId ?? ""), enabled: view === "diff" && !!diffId });
  const [centreTab, setCentreTab] = useState<RunTab>("report");
  const runProgramQ = useQuery({
    ...programQuery(storedRun?.program_id ?? ""),
    enabled: !!runId && !!storedRun?.program_id,
  });

  const runLadder = runProgramQ.data?.source_kind === "ladder";

  const editorRef = useRef<StEditorHandle>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const problemsTabRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelsRef = useRef<WorkspacePanels>(null);
  const wide = useMediaQuery(WORKSPACE_WIDE_ENOUGH_QUERY);
  const [cursorAt, setCursorAt] = useState<CursorPosition | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const moreActionsRef = useRef<HTMLButtonElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [replaceWith, setReplaceWith] = useState<ProgramVersionSummary | null>(null);
  const [savingVersion, setSavingVersion] = useState(false);
  const [recoveryCompare, setRecoveryCompare] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const conflict = snap.sync.kind === "conflict" ? snap.sync : null;
  const conflictKey = conflict ? (conflict.theirs?.revision ?? 0) : null;
  const [seenConflict, setSeenConflict] = useState<number | null>(null);
  if (conflictKey !== null && seenConflict !== conflictKey) {
    setSeenConflict(conflictKey);
    setConflictOpen(true);
  }

  const source = snap.source;
  const readOnlyEditor = archived || snap.status !== "ready";
  const compile = useCompile({ source, enabled: !readOnlyEditor, documentKey: projectId });
  const info = useQuery(toolchainInfoQuery);
  const compilerLabel = info.data
    ? `${info.data.compiler.name} ${info.data.compiler.version}`
    : null;
  const summaryInput = { ...compile, readOnly: readOnlyEditor, compilerLabel };
  const compileBadge = toolbarBadge(summaryInput);
  const compileStatus = statusBarCompile(summaryInput);
  const diagnostics = readOnlyEditor ? [] : (compile.outcome?.result.diagnostics ?? []);
  const counts = countDiagnostics(diagnostics);
  const bytes = sourceBytes(source);

  const sameAsVersion = base && base.source === source ? base.version : null;
  const sync = syncBadge(snap.sync, { sameAsVersion, online });
  const edited = base ? base.source !== source : source !== "";
  /** Something would be lost if another program replaced the draft. */
  const unsaved = edited || ladderEdits.model !== null;
  /** The version that the editor shows exactly: the only thing a draft can export. */
  const saved = base && !unsaved ? base : null;

  // --- dock: tab, scenario, Show in trace -----------------------------------------------------

  const [dockTab, setDockTab] = useState<DockTab>("assertions");
  const [selectedAssertion, setSelectedAssertion] = useState<string | null>(null);
  const [scenarioChoice, setScenarioChoice] = useState<{ run: string | null; id: string } | null>(
    null,
  );
  const [seek, setSeek] = useState<{ ms: number; nonce: number } | null>(null);
  const fallbackScenario = runMatchesPlant
    ? defaultScenario(scenarioIds, events.live, report)
    : (scenarioIds[0] ?? null);
  const scenario =
    scenarioChoice && scenarioChoice.run === (run?.id ?? null)
      ? scenarioChoice.id
      : fallbackScenario;
  const cursor = useMemo(() => new CursorStore(), []);
  const traceCursor = useTraceCursor(cursor);

  const showInTrace = (target: TraceTarget) => {
    setScenarioChoice({ run: run?.id ?? null, id: target.scenario });
    setSeek((prev) => ({ ms: target.startMs, nonce: (prev?.nonce ?? 0) + 1 }));
    setDockTab("trace");
    panelsRef.current?.expand("bottom");
  };

  let traceSource: TraceSource;
  if (!run || !runMatchesPlant || !scenario) {
    traceSource = { kind: "none", message: "Run the program to record a trace of each scenario." };
  } else if (terminal) {
    const outcome = report?.scenarios.find((s) => s.id === scenario)?.outcome;
    traceSource =
      outcome === "not_run" || (report && !outcome)
        ? { kind: "none", message: "This scenario was not run." }
        : { kind: "stored", runId: run.id, scenario };
  } else {
    const store = events.traces.get(scenario);
    traceSource =
      store && !events.brokenTraces.has(scenario)
        ? { kind: "live", store }
        : {
            kind: "none",
            message: events.brokenTraces.has(scenario)
              ? "The live trace of this scenario could not be drawn. The stored trace appears when the run finishes."
              : "This scenario has not started yet.",
          };
  }

  const choosePlant = (id: string | null) => {
    const stored = id ?? NO_PLANT_CHOICE;
    setChosenPlant(stored);
    writePlant(projectId, stored);
    if (!hasRealTimes(id, plants.data?.items)) spec.sync.choosePlant(id);
    control.clearRefused();
  };

  /** The power flow of a program: only from a run of that very program (design spec §15.3). */
  const flowOf = (programId: string): PowerFlow => {
    if (!run) return { kind: "none", message: "Run the program to see its power flow." };
    if (run.program_id !== programId) {
      const other = run.program_id ? versionOf(run.program_id) : undefined;
      return {
        kind: "none",
        message: other
          ? `The last run verified v${other}, not this program.`
          : "The last run did not verify this program.",
      };
    }
    if (!runMatchesPlant)
      return { kind: "none", message: "The last run used another plant than the one chosen." };
    if (traceSource.kind === "none" || !scenario)
      return {
        kind: "none",
        message: active ? "Waiting for the first scenario…" : "This scenario was not run.",
      };
    return {
      kind: "run",
      label: `${runProgramLabel(run, versionOf, "title")} · ${scenario}`,
      stored: traceSource.kind === "stored" ? { runId: run.id, scenario } : null,
      live: traceSource.kind === "live" ? (events.internals.get(scenario) ?? null) : null,
    };
  };
  const ladderShown = runId
    ? centreTab === "ladder"
    : centreChoice === "program" && (viewingId ? versionView : view) === "ladder";

  // --- actions ----------------------------------------------------------------------------------

  const active = !!storedRun && !terminal;
  const disabledReason = runDisabledReason({
    online,
    plantId,
    emailVerified,
    usage: usage.data,
    sourceEmpty: source.trim() === "",
    draftReady: snap.status === "ready",
    refused: control.refused,
    ladderFaults: ladderEdits.faults.length > 0,
    long: realTimes,
  });
  // What an agent run needs: the same limits, without a program or a plant.
  const agentReason =
    runDisabledReason({
      online,
      plantId: "any",
      emailVerified,
      usage: usage.data,
      sourceEmpty: false,
      draftReady: true,
      refused: control.refused,
    }) ?? (budgetWords(usage.data)?.none ? "AI budget used up" : null);
  function requestProposal(id: string) {
    if (proposal.state?.status === "draft") setReplaceProposal(id);
    else void proposal.write("propose", id);
  }
  const generate = () => {
    if (!lastVersion || agentReason !== null || archived) return;
    if (composing && !lockedPlant) return;
    void control.startAgent(lastVersion.id, lockedPlant?.definition.id ?? lastVersion.plant_id);
  };
  const confirmAndGenerate = async () => {
    try {
      const version = await spec.sync.confirm();
      if (!version) return;
      if (composing) {
        setEditingSpec(false);
        requestProposal(version.id);
      } else if (agentReason === null) await control.startAgent(version.id, version.plant_id);
      else toast(`Spec v${specVersions.length + 1} confirmed`, { description: agentReason });
    } catch (error) {
      toast.error("Could not confirm the spec", {
        description: isApiError(error) ? error.message : undefined,
      });
    }
  };
  const regularAction: RunAction = specSnap.confirming
    ? { kind: "starting", label: "Confirming…" }
    : confirmed
      ? {
          kind: "run",
          label: "Generate and verify",
          disabledReason: agentReason,
          onRun: generate,
          tooltip: `The agent writes a program for spec v${specVersions.length} and checks it (Ctrl Shift Enter)`,
        }
      : {
          kind: "run",
          confirm: true,
          label: `Confirm spec v${specVersions.length + 1}`,
          disabledReason: specVersionId
            ? "Go back to the draft to confirm it"
            : confirmBlockedReason(specSnap),
          onRun: () => void confirmAndGenerate(),
          tooltip: "Lock this version, then generate and verify a program (Ctrl Shift Enter)",
        };
  function compositionAction(): RunAction {
    if (specSnap.confirming || proposal.job === "confirm" || proposal.job === "propose")
      return { kind: "starting", label: proposal.job === "propose" ? "Proposing…" : "Confirming…" };
    const reason = specVersionId
      ? "Go back to the draft"
      : (confirmBlockedReason(specSnap) ?? proposal.blocked ?? agentReason);
    if (!confirmed || !lastVersion)
      return {
        kind: "run",
        confirm: true,
        label: `Confirm spec v${specVersions.length + 1}`,
        disabledReason: reason,
        onRun: () => void confirmAndGenerate(),
        tooltip: "Lock the specification and request a plant for review",
      };
    if (editingSpec)
      return {
        kind: "run",
        label: "Review plant",
        disabledReason: specVersionId ? "Go back to the draft" : null,
        tooltip: "Review the plant for this spec",
        onRun: () => setEditingSpec(false),
      };
    if (lockedPlant)
      return {
        kind: "run",
        label: "Generate and verify",
        disabledReason: reason,
        onRun: generate,
        tooltip: "Verify against this confirmed model at level 2",
      };
    if (matching?.status === "draft")
      return {
        kind: "run",
        confirm: true,
        label: "Confirm and verify",
        disabledReason: reason,
        tooltip: "Lock this plant and verify at level 2",
        onRun: () => void proposal.write("confirm", lastVersion.id, control.startAgent),
      };
    return {
      kind: "run",
      label: matching?.status === "failed" ? "Retry proposal" : "Propose plant",
      disabledReason: reason,
      tooltip: "Request a plant from the confirmed specification",
      onRun: () => requestProposal(lastVersion.id),
    };
  }
  const specAction = composing ? compositionAction() : regularAction;
  const startRun = () => {
    if (archived || control.starting || disabledReason !== null || !plantId) return;
    void control.start(
      ladderEdits.model
        ? { kind: "ladder", ladder: ladderEdits.model }
        : base && !edited
          ? { kind: "saved", id: base.id }
          : { kind: "st", source },
      plantId,
    );
  };
  const stopRun = () => {
    if (storedRun && active && !storedRun.cancel_requested_at) void control.stop(storedRun);
  };
  let action: RunAction;
  if (archived) action = { kind: "none" };
  else if (control.starting) action = { kind: "starting" };
  else if (
    active &&
    storedRun &&
    (storedRun.cancel_requested_at || control.stopping === storedRun.id)
  )
    action = { kind: "stopping" };
  else if (active) action = { kind: "stop", onStop: stopRun };
  else if (!runId && centreChoice === null) action = { kind: "none" };
  else if (!runId && centreChoice === "spec") action = specAction;
  else
    action = {
      kind: "run",
      disabledReason,
      onRun: startRun,
      label: runId ? "Run your draft" : "Run",
      tooltip: `${unsaved ? "Save the editor as a version and verify it" : "Verify this version"} against ${plant?.definition.name ?? "the plant"} (Ctrl Shift Enter)`,
    };

  /** True when the editor is saved as a version. */
  const saveVersion = async (label: string | null): Promise<boolean> => {
    if (archived || savingVersion || snap.status !== "ready" || ladderEdits.faults.length)
      return false;
    setSavingVersion(true);
    const known = new Set(versions.map((v) => v.id));
    try {
      // A ladder program that is unchanged is saved with its ladder, not as its ST alone.
      const ladder =
        ladderEdits.model ??
        (hasLadder && base && !edited
          ? (await queryClient.fetchQuery(programLadderQuery(base.id))).ladder
          : null);
      const version = ladder
        ? await saveLadder(projectId, ladder, label)
        : await saveProgram(projectId, { source, label });
      await draftSaved(version, ladder ? "ladder" : "st");
      await programs.refetch();
      toast(
        known.has(version.id)
          ? `Already saved as v${version.version}`
          : `Saved as v${version.version}`,
      );
      return true;
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) {
        toast.error("Could not save the version", {
          description: isApiError(error) ? error.message : undefined,
        });
      }
      return false;
    } finally {
      setSavingVersion(false);
    }
  };

  /** A round's program, read-only; with `against`, its changes from that program. */
  const openProgram = (id: string, against: string | null) => {
    const url = `/projects/${projectId}?version=${id}${against ? `&against=${against}` : ""}`;
    setCentreChoice("program");
    if (runId) router.push(url);
    else router.replace(url, { scroll: false });
  };
  const openVersion = (v: ProgramVersionSummary) => {
    setCentreChoice("program");
    if (runId) {
      router.push(`/projects/${projectId}?version=${v.id}`);
      return;
    }
    router.replace(`/projects/${projectId}?version=${v.id}`, { scroll: false });
  };
  const closeVersion = () => router.replace(`/projects/${projectId}`, { scroll: false });
  const loadVersion = async (v: ProgramVersionSummary) => {
    const target = await fetchVersion(v.id);
    if (!target) return;
    setView(null);
    ladderEdits.discard();
    draft.sync.loadVersion({ id: target.id, source: target.source });
    closeVersion();
  };
  const editVersion = (v: ProgramVersionSummary) => {
    if (unsaved) setReplaceWith(v);
    else void loadVersion(v);
  };
  // A version's text, from the cache or the API.
  const fetchVersion = (id: string) =>
    queryClient.fetchQuery(programQuery(id)).catch(() => {
      toast.error("Could not open the version");
      return null;
    });

  // The program an agent run kept goes into the editor, unless that would replace work in it.
  const followedRun = useRef<string | null>(null);
  const keepAgentProgram = useEffectEvent((programId: string) => {
    if (runId || archived || unsaved) return;
    void fetchVersion(programId).then((v) => {
      if (!v) return;
      setView(null);
      draft.sync.loadVersion({ id: v.id, source: v.source });
    });
  });
  const agentRunId = agentRun?.run.id ?? null;
  const agentProgramId = agentRun?.run.program_id ?? null;
  useEffect(() => {
    if (!agentRunId) return;
    if (!terminal) followedRun.current = agentRunId;
    else if (followedRun.current === agentRunId) {
      followedRun.current = null;
      if (agentProgramId) keepAgentProgram(agentProgramId);
    }
  }, [agentRunId, agentProgramId, terminal]);

  /** Open the draft's ST on a place. The editor is measured again once it is on screen. */
  const revealInSt = (line: number | null, column?: number | null) => {
    if (view === "ladder") setView("edit");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => editorRef.current?.revealPosition(line, column)),
    );
  };

  const focusProblems = () => {
    setDockTab("problems");
    panelsRef.current?.expand("bottom");
    requestAnimationFrame(() => (problemsRef.current ?? problemsTabRef.current)?.focus());
  };

  /** Change the view of what the centre shows: the open version's, or the draft's. */
  const showView = (next: EditorView) => {
    if (viewingId) setVersionChoice({ id: viewingId, view: next });
    else setView(next);
  };

  // --- keyboard (design spec §13.12) --------------------------------------------------------------

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !wide) return; // the narrow view is read-only
    const inEditor = event.target instanceof Element && event.target.closest(".monaco-editor");
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.shiftKey && event.key === "Enter" && !inEditor) {
      event.preventDefault();
      if (action.kind === "run" && action.disabledReason === null) action.onRun();
    } else if (mod && !event.shiftKey && event.key === "." && !inEditor) {
      event.preventDefault();
      stopRun();
    } else if (mod && !event.shiftKey && event.key.toLowerCase() === "s") {
      event.preventDefault(); // never the browser's "save page"
      if (!inEditor) void saveVersion(null);
    } else if (
      !inEditor &&
      !isTypingTarget(event.target) &&
      (event.key === "F7" ||
        (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "b"))
    ) {
      event.preventDefault();
      compile.compile();
    } else if (event.altKey && event.shiftKey && event.code === "Digit3" && !runId) {
      event.preventDefault();
      setCentreChoice("spec");
    } else if (event.altKey && event.shiftKey && event.code === "Digit4") {
      event.preventDefault();
      if (runId) {
        if (runLadder) setCentreTab("ladder");
      } else if (viewingId ? viewingLadder : hasLadder) {
        setCentreChoice("program");
        showView("ladder");
      }
    } else if (
      event.altKey &&
      event.shiftKey &&
      (event.code === "Digit1" || event.code === "Digit2")
    ) {
      event.preventDefault();
      const first = event.code === "Digit1";
      if (!runId) setCentreChoice("program");
      if (runId) setCentreTab(first ? "report" : "program");
      else if (!viewingId || first) showView(first ? "edit" : "diff");
    } else if (
      event.key === "?" &&
      !mod &&
      !event.altKey &&
      !isTypingTarget(event.target) &&
      !inEditor
    ) {
      event.preventDefault();
      setShortcutsOpen(true);
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // --- announcements --------------------------------------------------------------------------

  const polite = run
    ? `${active && events.live.round ? `Round ${events.live.round}: ` : ""}${politeAnnouncement(run)}`
    : "";
  const assertive = useOnce(report ? failureAnnouncement(report) : null, report?.run_id ?? null);

  // --- pieces ---------------------------------------------------------------------------------

  const runLabel = run
    ? `${runProgramLabel(run, versionOf, "title")}, ${formatTime(run.created_at)}`
    : null;

  const scenarioSelect =
    run && runMatchesPlant && scenarioIds.length ? (
      <Select value={scenario ?? ""} onValueChange={(id) => setScenarioChoice({ run: run.id, id })}>
        <SelectTrigger
          size="sm"
          aria-label="Scenario"
          className="h-6 min-w-0 shrink font-mono text-code-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {scenarioIds.map((id) => (
            <SelectItem key={id} value={id} className="font-mono text-code-sm">
              {id}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null;

  const problems =
    runId && report?.program && report.failure_category === "compile_error" ? (
      <div className="flex flex-col">
        <p className="border-b border-border px-3 py-1.5 text-body-sm text-fg-muted">
          From this run&apos;s compile of v{report.program.version}
        </p>
        <VerificationReport report={report} className="max-w-none p-3" />
      </div>
    ) : (
      <ProblemsList
        outcome={compile.outcome}
        failure={compile.failure}
        compiling={compile.compiling}
        elapsedMs={compile.elapsedMs}
        stale={compile.stale}
        empty={source.trim() === ""}
        readOnly={readOnlyEditor}
        online={compile.online}
        rateLimitSecondsLeft={compile.rateLimitSecondsLeft}
        autoCompile={compile.autoCompile}
        compilerLabel={compilerLabel}
        sourceBytes={bytes}
        fileName={`${fileStem(project.name)}.st`}
        onSelectProblem={(d) => revealInSt(d.line ?? null, d.column)}
        onRetry={compile.compile}
        listRef={problemsRef}
        announce={false}
      />
    );

  const traceIo = traceCursor.store?.getSnapshot();
  const valueAt = traceIo
    ? (tag: string) => traceIo.byName.get(tag)?.values[traceCursor.index]
    : undefined;

  const left = (
    <ProgramPane
      versions={{
        items: versions,
        pending: programs.isPending,
        error: programs.error,
        hasMore: programs.hasNextPage,
        loadingMore: programs.isFetchingNextPage,
        onLoadMore: () => void programs.fetchNextPage(),
        onRetry: () => void programs.refetch(),
      }}
      openVersionId={runId ? (storedRun?.program_id ?? null) : viewingId}
      draftBaseId={snap.baseProgramId}
      onSelectVersion={openVersion}
      spec={
        <Group title="Spec" icon={ClipboardListIcon} count={null}>
          <SpecTree spec={specSnap.draft} onOpen={plantBusy ? undefined : showSpec} />
        </Group>
      }
      plant={plant}
      plantError={plantQ.error ?? benchQ.error}
      noPlantView={noPlantView}
      results={results}
      live={active}
      scenariosTotal={scenariosTotal}
      onSelectAssertion={(id) => {
        setSelectedAssertion(id);
        setDockTab("assertions");
        panelsRef.current?.expand("bottom");
      }}
      valueAt={valueAt}
      faulted={traceCursor.faulted}
    />
  );

  const archivedBanner = archived ? (
    <Banner tone="warning" icon={<ArchiveIcon aria-hidden="true" />}>
      Archived projects are read-only. Restore it to edit or run.
    </Banner>
  ) : null;
  const editorBanner = archivedBanner ? (
    archivedBanner
  ) : !online ? (
    <Banner tone="danger" icon={<WifiOffIcon aria-hidden="true" />}>
      You are offline. Keep editing: your changes are kept in this browser and saved when you are
      back online.
    </Banner>
  ) : snap.recovery ? (
    <Banner tone="warning" icon={<RotateCcwIcon aria-hidden="true" />}>
      This browser has changes from {formatTime(new Date(snap.recovery.savedAt).toISOString())} that
      were not saved to your draft.{" "}
      <Button
        variant="link"
        size="xs"
        className="h-auto p-0"
        onClick={() => setRecoveryCompare(true)}
      >
        Compare
      </Button>{" "}
      ·{" "}
      <Button
        variant="link"
        size="xs"
        className="h-auto p-0"
        onClick={() => draft.sync.restoreRecovery()}
      >
        Restore
      </Button>{" "}
      ·{" "}
      <Button
        variant="link"
        size="xs"
        className="h-auto p-0"
        onClick={() => draft.sync.discardRecovery()}
      >
        Discard
      </Button>
    </Banner>
  ) : null;

  const stEditsNotice =
    hasLadder && base && edited && !archived ? (
      <Banner tone="warning" icon={<TriangleAlertIcon aria-hidden="true" />}>
        Saving or running this creates an ST version without a ladder view. Ladder version v
        {base.version} stays in the history.
      </Banner>
    ) : null;

  // The text and the ladder never both have edits: one would undo the other.
  const stLocked = archived || ladderEdits.model !== null;
  const ladderNotice = ladderEdits.model ? (
    <Banner tone="neutral" icon={<LockIcon aria-hidden="true" />}>
      The ladder has edits that are not saved. Save or discard them to edit the ST.
    </Banner>
  ) : null;

  const draftEditor =
    snap.status === "error" ? (
      <div className="p-4">
        <ErrorState
          title="Could not load your draft"
          error={snap.error}
          onRetry={() => draft.sync.load(latest ?? null)}
        />
      </div>
    ) : snap.status === "loading" ? (
      <EditorSkeleton />
    ) : (
      <>
        <WorkspaceToolbar
          fileName={`${fileStem(project.name)}.st`}
          edited={edited}
          readOnly={archived}
          view={view}
          onViewChange={setView}
          hasLadder={hasLadder}
          versions={versions}
          diffAgainst={diffId}
          onDiffAgainstChange={setDiffAgainst}
          sync={sync}
          onSyncClick={snap.sync.kind === "conflict" ? () => setConflictOpen(true) : undefined}
          compileBadge={compileBadge}
          canSave={!archived && source.trim() !== "" && !ladderEdits.faults.length}
          saving={savingVersion}
          onSaveVersion={(label) => void saveVersion(label)}
          canCompile={compile.canCompile && !compile.compiling && !archived}
          compiling={compile.compiling}
          onCompile={compile.compile}
          autosave={autosave}
          onAutosaveChange={setAutosave}
          canDiscard={snap.revision > 0 || unsaved}
          onDiscard={() => setConfirmDiscard(true)}
          onOpenFile={() => {
            if (ladderEdits.model) toast.warning("Save or discard the ladder edits first");
            else fileInputRef.current?.click();
          }}
          exportVersion={saved?.version ?? null}
          onExport={() => setExportOpen(true)}
          moreRef={moreActionsRef}
          onShowShortcuts={() => setShortcutsOpen(true)}
        />
        {saved ? (
          <ExportDialog
            programId={saved.id}
            version={saved.version}
            open={exportOpen}
            onOpenChange={setExportOpen}
            openerRef={moreActionsRef}
          />
        ) : null}
        {ladderShown && view === "ladder" && !viewingId ? (
          base ? (
            <LadderPane
              key={base.id}
              projectId={projectId}
              projectName={project.name}
              program={base}
              flow={flowOf(base.id)}
              cursor={cursor}
              selection={ladderSelection}
              onShowInSt={(line) => revealInSt(line)}
              editing={{
                edits: ladderEdits,
                disabledReason: archived
                  ? "Archived projects are read-only."
                  : edited
                    ? "The ST has edits. Save them as a version, or undo them, to edit the ladder."
                    : null,
                onSave: () => void saveVersion(null),
                saving: savingVersion || control.starting,
              }}
              banner={
                <>
                  {editorBanner}
                  {edited ? (
                    <Banner tone="warning" icon={<TriangleAlertIcon aria-hidden="true" />}>
                      The ST has edits that this ladder does not show. This is v{base.version}.
                    </Banner>
                  ) : null}
                </>
              }
            />
          ) : (
            <LadderSkeleton />
          )
        ) : null}
        {/* Kept while the ladder is shown, so the editor keeps its undo history and position. */}
        <div className="flex min-h-0 flex-1 flex-col" hidden={view === "ladder"}>
          <RungStEditor
            ref={editorRef}
            path={`project/${projectId}/draft`}
            value={source}
            onChange={stLocked ? undefined : (value) => draft.sync.setSource(value)}
            mode={
              view === "diff" && diffQ.data && !archived ? "diff" : stLocked ? "readonly" : "edit"
            }
            diffBase={diffQ.data?.source ?? ""}
            diagnostics={diagnostics}
            stale={compile.stale || compile.compiling || compile.failure !== null}
            onCompile={compile.compile}
            onFocusProblems={focusProblems}
            onRun={startRun}
            onStop={stopRun}
            onSaveVersion={() => void saveVersion(null)}
            onCursorChange={setCursorAt}
            ariaLabel={`Structured Text: ${project.name}${archived ? " (read-only)" : ""}`}
            banner={
              <>
                {editorBanner}
                {stEditsNotice}
                {ladderNotice}
              </>
            }
            rungSelection={ladderSelection}
            ladderId={hasLadder && base && !edited ? base.id : null}
            shown={view !== "ladder"}
          />
        </div>
      </>
    );

  let centre: ReactNode;
  if (runId) {
    const rp = runProgramQ.data;
    const missingProgram = storedRun && !storedRun.program_id;
    centre = (
      <Tabs
        value={centreTab}
        onValueChange={(v) => setCentreTab(v as RunTab)}
        className="flex h-full min-h-0 flex-col gap-0 bg-panel"
      >
        <div className="flex h-9 shrink-0 items-end gap-2 border-b border-border px-2">
          <TabsList variant="line" aria-label="Run" className="h-9 border-b-0">
            <TabsTrigger value="report" aria-keyshortcuts="Alt+Shift+1">
              Report
            </TabsTrigger>
            {runLadder ? (
              <TabsTrigger value="ladder" aria-keyshortcuts="Alt+Shift+4">
                Ladder
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="program" aria-keyshortcuts="Alt+Shift+2">
              Program {rp ? `v${rp.version}` : ""}
            </TabsTrigger>
          </TabsList>
          {rp ? (
            <div className="ml-auto flex h-9 shrink-0 items-center gap-2">
              <span className="font-mono text-code-sm text-fg-muted" title={rp.sha256}>
                v{rp.version} · sha256 {shortSha(rp.sha256)}…
              </span>
              <ExportMenu programId={rp.id} version={rp.version} runId={runId} />
            </div>
          ) : null}
        </div>
        <TabsContent value="report" className="min-h-0 overflow-auto">
          {!storedRun && runQ.isError ? (
            <RunNotFound projectId={projectId} error={runQ.error} />
          ) : events.connection === "not_found" ? (
            <RunNotFound projectId={projectId} error={null} />
          ) : report ? (
            <VerificationReport
              report={report}
              timeLimitSeconds={storedRun?.time_limit_seconds}
              headline={agentRun?.outcome}
              onShowInTrace={runMatchesPlant ? showInTrace : undefined}
              action={<ReportPageLink runId={report.run_id} />}
            >
              <ProgramExplanation text={agentRun?.explanation ?? null} scripted={report.scripted} />
            </VerificationReport>
          ) : storedRun && !terminal ? (
            <div className="flex flex-col gap-2 p-4">
              <p className="text-body-md text-fg-muted">
                The report is written when the run finishes.
              </p>
            </div>
          ) : reportQ.isError ? (
            <div className="p-4">
              <ErrorState
                title="Could not load the report"
                error={reportQ.error}
                onRetry={() => void reportQ.refetch()}
              />
            </div>
          ) : (
            <div
              className="flex flex-col gap-2 p-4"
              aria-busy="true"
              aria-label="Loading the report"
            >
              <Skeleton className="h-6 w-64" />
              <Skeleton className="h-4 w-96" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}
        </TabsContent>
        {rp && runLadder ? (
          <TabsContent value="ladder" className="flex min-h-0 flex-col">
            <LadderPane
              projectId={projectId}
              projectName={project.name}
              program={rp}
              flow={flowOf(rp.id)}
              cursor={cursor}
              selection={ladderSelection}
              onShowInSt={() => setCentreTab("program")}
              readOnlyReason="A run's program cannot be changed. Edit the ladder in your draft."
              draftLabel
            />
          </TabsContent>
        ) : null}
        <TabsContent value="program" className="flex min-h-0 flex-col">
          <Banner tone="neutral" icon={<LockIcon aria-hidden="true" />}>
            {missingProgram
              ? `${runProgramLabel(storedRun, versionOf, "title")}.`
              : "This is the version this run verified."}{" "}
            <Link
              href={`/projects/${projectId}`}
              className="text-primary underline-offset-2 hover:underline"
            >
              Back to your draft
            </Link>
          </Banner>
          {missingProgram ? null : rp ? (
            <RungStEditor
              rungSelection={ladderSelection}
              ladderId={runLadder ? rp.id : null}
              path={`program/${rp.id}`}
              value={rp.source}
              mode="readonly"
              ariaLabel={`Structured Text: v${rp.version} (read-only)`}
            />
          ) : (
            <EditorSkeleton />
          )}
        </TabsContent>
      </Tabs>
    );
  } else if (viewingId) {
    const v = viewingQ.data;
    const summary = versions.find((s) => s.id === viewingId);
    centre = (
      <div className="flex h-full min-h-0 flex-col bg-panel">
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-2 py-1">
          <span className="font-mono text-code-md">{v ? `v${v.version}` : "…"}</span>
          <DraftLabel className="shrink-0" />
          <ScriptedLabel scripted={v?.scripted} className="shrink-0" />
          {v?.label && v.label !== DRAFT_LABEL_TEXT ? (
            <span className="truncate text-body-sm text-fg-muted">{v.label}</span>
          ) : null}
          <span className="font-mono text-code-sm text-fg-muted" title={v?.sha256}>
            {v ? shortSha(v.sha256) : ""}
          </span>
          {viewingLadder ? (
            <ViewSwitch view={versionView} onChange={showView} hasLadder hasChanges={false} />
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {v ? <ExportMenu programId={v.id} version={v.version} /> : null}
            <Button size="sm" variant="ghost" onClick={closeVersion}>
              Back to your draft
            </Button>
            {!archived && summary ? (
              <Button size="sm" variant="outline" onClick={() => editVersion(summary)}>
                Open v{summary.version} to edit
              </Button>
            ) : null}
          </div>
        </div>
        {viewingQ.isError ? (
          <div className="p-4">
            <ErrorState
              title="Could not load this version"
              error={viewingQ.error}
              onRetry={() => void viewingQ.refetch()}
            />
          </div>
        ) : v && versionView === "ladder" ? (
          ladderShown ? (
            <LadderPane
              key={v.id}
              projectId={projectId}
              projectName={project.name}
              program={v}
              flow={flowOf(v.id)}
              cursor={cursor}
              selection={ladderSelection}
              onShowInSt={() => showView("edit")}
              readOnlyReason={`Versions cannot be changed. Open v${v.version} to edit it.`}
              banner={
                <Banner tone="neutral" icon={<LockIcon aria-hidden="true" />}>
                  Versions are read-only. Your draft is kept as it is.
                </Banner>
              }
            />
          ) : null
        ) : v ? (
          <RungStEditor
            rungSelection={ladderSelection}
            ladderId={viewingLadder ? v.id : null}
            path={`program/${v.id}`}
            value={v.source}
            mode={againstId && againstQ.data ? "diff" : "readonly"}
            diffBase={againstQ.data?.source ?? ""}
            ariaLabel={
              againstQ.data
                ? `Changes from v${againstQ.data.version} to v${v.version} (read-only)`
                : `Structured Text: v${v.version} (read-only)`
            }
            banner={
              <Banner tone="neutral" icon={<LockIcon aria-hidden="true" />}>
                {againstQ.data
                  ? `Changes from v${againstQ.data.version} (left) to v${v.version} (right). `
                  : ""}
                Versions are read-only. Your draft is kept as it is.
              </Banner>
            }
          />
        ) : (
          <EditorSkeleton />
        )}
      </div>
    );
  } else {
    centre = <div className="flex h-full min-h-0 flex-col bg-panel">{draftEditor}</div>;
  }

  // The run route shows the run; the project shows its spec or its program. The program view stays
  // mounted while the spec is shown, so the editor keeps its undo history and position.
  if (!runId) {
    centre = (
      <div className="flex h-full min-h-0 flex-col bg-panel">
        <CentreSwitch
          view={centreChoice ?? "spec"}
          onChange={(next) => (next === "spec" ? showSpec() : showProgram())}
        >
          {centreChoice === "spec" && reviewing ? (
            <div className="flex items-center gap-2 text-body-sm">
              <LockIcon aria-hidden className="size-3.5" /> Spec v{specVersions.length} confirmed
              {!archived && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={plantBusy}
                  onClick={() => setEditingSpec(true)}
                >
                  Edit spec
                </Button>
              )}
            </div>
          ) : centreChoice === "spec" ? (
            <SpecToolbar
              snapshot={specSnap}
              archived={archived}
              versionId={specVersionId}
              onVersionChange={setSpecVersionId}
            />
          ) : null}
        </CentreSwitch>
        {centreChoice === null ? <EditorSkeleton /> : null}
        {centreChoice === "spec" ? archivedBanner : null}
        {centreChoice === "spec" && composing && !confirmed && proposal.read.isError && (
          <ErrorState
            title="Could not load the plant"
            error={proposal.read.error}
            onRetry={() => void proposal.read.refetch()}
          />
        )}
        {centreChoice === "spec" && reviewing ? (
          <div className="min-h-0 flex-1 scroll-py-2 overflow-auto">
            <PlantProposal
              proposal={proposal}
              versions={specVersions}
              online={online}
              readOnly={archived || !matching || active || !!specSnap.pending}
              onReplace={
                !archived && matching && lastVersion && !active && !agentReason
                  ? () => requestProposal(lastVersion.id)
                  : undefined
              }
            />
          </div>
        ) : centreChoice === "spec" ? (
          <SpecView
            snapshot={specSnap}
            sync={spec.sync}
            archived={archived}
            versionId={specVersionId}
            onVersionChange={setSpecVersionId}
            plantName={plantName}
            onDescribe={describe}
            onWriteProgram={showProgram}
          />
        ) : null}
        {programShown ? (
          <div className="min-h-0 flex-1" hidden={centreChoice !== "program"}>
            {centre}
          </div>
        ) : null}
      </div>
    );
  }

  const dock = (
    <EvidenceDock
      tab={dockTab}
      onTabChange={setDockTab}
      runLabel={runMatchesPlant ? runLabel : null}
      scenarioSelect={scenarioSelect}
      noPlantView={noPlantView}
      plant={plant}
      results={results}
      live={active}
      scenariosTotal={scenariosTotal}
      selectedAssertion={selectedAssertion}
      onSelectAssertion={setSelectedAssertion}
      onShowInTrace={showInTrace}
      report={runMatchesPlant ? (report ?? null) : null}
      onOpenReport={run ? () => router.push(`/projects/${projectId}/runs/${run.id}`) : undefined}
      problemCount={
        readOnlyEditor || !compile.outcome ? null : counts.errors + counts.warnings + counts.infos
      }
      problemsTabRef={problemsTabRef}
      onEscape={() => editorRef.current?.focus()}
      keepTrace={ladderShown}
      trace={
        plant ? (
          <div className="flex h-full min-h-0 flex-col">
            {run && runMatchesPlant ? (
              <PlantChangedNote ran={run.plant_version} now={plant.version} />
            ) : null}
            <div className="min-h-0 flex-1">
              <TracePanel
                key={`${run?.id ?? "none"}:${scenario}:${traceSource.kind}:${seek?.nonce ?? 0}`}
                plant={plant}
                source={traceSource}
                initialMs={seek?.ms}
                cursor={cursor}
              />
            </div>
          </div>
        ) : (
          <p className="p-3 text-body-md text-fg-muted">
            {noPlantView ?? "Choose a plant in the run bar to see its trace."}
          </p>
        )
      }
      problems={problems}
      log={
        <RunLog
          lines={events.live.log}
          empty={
            run
              ? terminal && !runId
                ? "Open the run to see its log."
                : "Waiting for the run's first events…"
              : "No run yet."
          }
        />
      }
    />
  );

  const agentPane = (
    <AgentPane
      snapshot={specSnap}
      sync={spec.sync}
      usage={usage.data}
      plantLabel={
        composing || (runId && composed)
          ? lockedPlant || (runId && composed)
            ? "Composed plant · level 2"
            : "Compose a plant · level 2 requested"
          : specSnap.plantId
            ? `${plantName(specSnap.plantId)} · level 3`
            : `${NO_PLANT} · scripted inputs, level 1`
      }
      onBeforeSend={() => {
        // Before a draft exists the choice is only on this screen: the message carries it.
        if (!specSnap.draft && !realTimes && plantChoice !== undefined)
          spec.sync.choosePlant(plantChoice);
      }}
      readOnly={archived}
      emailVerified={emailVerified}
      online={online}
      runActive={active}
      plantBusy={plantBusy}
      onShowHistory={() => setRightChoice("runs")}
      onOpenSpec={() => {
        setSpecVersionId(null);
        showSpec();
      }}
      composerRef={composerRef}
    >
      {agentRun ? (
        <>
          <AgentRounds
            run={agentRun.run}
            rounds={agentRun.rounds}
            live={active ? events.live : null}
            report={report}
            specLabel={specVersionLabel(specVersions, agentRun.run.spec_version_id)}
            versionOf={versionOf}
            onOpenProgram={openProgram}
            onShowInTrace={runMatchesPlant ? showInTrace : undefined}
          />
          {/* On the run route the report carries it, beside the verdict. */}
          {runId ? null : (
            <ProgramExplanation text={agentRun.explanation} scripted={agentRun.run.scripted} />
          )}
        </>
      ) : null}
    </AgentPane>
  );

  const right =
    rightView === "agent" ? (
      agentPane
    ) : (
      <RunsPane
        projectId={projectId}
        current={active ? run : null}
        live={active ? events.live : EMPTY_LIVE_RUN}
        scenarios={plant?.definition.scenarios ?? []}
        selectedRunId={runId}
        programId={snap.baseProgramId}
        versionOf={versionOf}
        plantName={plantName}
        usage={usage.data}
        onShowAgent={() => setRightChoice("agent")}
      />
    );

  const stageRun = agentRun?.run ?? null;
  // Only the immutable run page names a version. The editor may have unsaved changes.
  const reason =
    runId && storedRun?.project_id === projectId
      ? unavailable(storedRun)
      : "Open a passed run in this project first";
  const stageBar = (
    <StageBar
      stages={[
        ...stages({
          draft: specSnap.draft,
          plantId: specSnap.plantId,
          versions: specVersions,
          run: !runId && !runMatchesPlant && (composing || composed) ? null : stageRun,
          needsPlant: composing && !lockedPlant && !active,
          round: events.live.round,
        }),
        {
          id: "review",
          name: "Review & approve",
          href: runId ? "/deployments?run=" + encodeURIComponent(runId) : undefined,
          state: reason ? "locked" : "todo",
          detail: reason,
        },
        {
          id: "deploy",
          name: "Deploy",
          href: "/deployments?project=" + encodeURIComponent(projectId),
          state: reason ? "locked" : "todo",
          detail: reason,
        },
      ]}
      onSelect={(id: Stage["id"]) => {
        if (id === "describe") describe();
        else if (id === "spec") showSpec();
        else if (runId) setCentreTab("report");
        else showProgram();
      }}
    />
  );

  const liveStatus: ConnectionStatus | null = !active
    ? null
    : events.connection === "connected"
      ? "connected"
      : events.connection === "reconnecting"
        ? "reconnecting"
        : events.connection === "offline"
          ? "offline"
          : "connecting";

  const statusBar = (
    <StatusBar
      start={
        <>
          {online ? (
            <StatusBarItem>
              <CircleIcon aria-hidden="true" />
              Online
            </StatusBarItem>
          ) : (
            <StatusBarItem tone="danger">
              <WifiOffIcon aria-hidden="true" />
              Offline · edits kept in this browser
            </StatusBarItem>
          )}
          {liveStatus ? (
            <StatusBarItem
              tone={
                liveStatus === "reconnecting"
                  ? "warning"
                  : liveStatus === "offline"
                    ? "danger"
                    : "neutral"
              }
            >
              <ConnectionIndicator
                status={liveStatus}
                subject="Live"
                detail={
                  liveStatus === "reconnecting"
                    ? "Live updates paused · the run continues on the server"
                    : undefined
                }
                className="border-0 bg-transparent p-0"
              />
              {liveStatus === "reconnecting" ? (
                <span>· the run continues on the server</span>
              ) : null}
            </StatusBarItem>
          ) : null}
          {run ? <StatusBarItem data-testid="status-run">{statusWords(run)}</StatusBarItem> : null}
          {!runId ? (
            <StatusBarItem data-testid="status-compile">{compileStatus.label}</StatusBarItem>
          ) : null}
          {cursorAt && !runId ? (
            <StatusBarItem>
              Ln {cursorAt.line}, Col {cursorAt.column}
            </StatusBarItem>
          ) : null}
        </>
      }
      end={
        <>
          <StatusBarItem className="border-r-0 border-l @max-[1200px]/status:hidden">
            Structured Text
          </StatusBarItem>
          <StatusBarItem
            className="border-r-0 border-l"
            tone={bytes > MAX_SOURCE_BYTES ? "danger" : bytes > 56 * 1024 ? "warning" : "neutral"}
          >
            {formatKiB(bytes)} of 64 KiB
          </StatusBarItem>
          {compilerLabel ? (
            <StatusBarItem className="border-r-0 border-l font-mono">{compilerLabel}</StatusBarItem>
          ) : null}
          {info.data ? (
            <StatusBarItem className="border-r-0 border-l font-mono">
              OpenPLC {info.data.runtime.version}
            </StatusBarItem>
          ) : null}
          {plant ? (
            <StatusBarItem className="min-w-0 border-r-0 border-l">
              <span className="truncate">
                {plantId || plant.definition.version === 2 ? plant.definition.name : NO_PLANT}
              </span>
              <span className="shrink-0">
                · level {plant.definition.version === 2 ? 2 : plantId ? 3 : 1}
              </span>
            </StatusBarItem>
          ) : null}
        </>
      }
    />
  );

  return (
    <AppShell
      breadcrumb={<Crumbs project={project} runLabel={runId ? runLabel : null} />}
      statusBar={wide ? statusBar : undefined}
    >
      {wide ? (
        <h1 className="sr-only">
          {project.name}
          {runId && runLabel ? `: ${runLabel}` : ""}
        </h1>
      ) : null}
      <div aria-live="polite" className="sr-only">
        {polite}
      </div>
      <div aria-live="assertive" className="sr-only">
        {assertive}
      </div>
      <CompileAnnouncement outcome={compile.outcome} />
      <WorkspaceLayout
        panelsRef={panelsRef}
        labels={{ right: "Agent" }}
        verifying={active || runId !== null}
        top={
          <RunBar
            plants={
              plants.data?.items.filter(
                (p) => runId || centreChoice !== "spec" || !p.rig_time_of,
              ) ?? null
            }
            plantId={noPlantView && runId ? undefined : plantChoice}
            composition={
              (runId && composed) || (composing && lockedPlant)
                ? "locked"
                : composing
                  ? "choose"
                  : undefined
            }
            onCompose={
              runId
                ? undefined
                : () => {
                    setEditingSpec(false);
                    control.clearRefused();
                    setChosenPlant(COMPOSE_CHOICE);
                    writePlant(projectId, COMPOSE_CHOICE);
                    spec.sync.choosePlant(null);
                    setSpecVersionId(null);
                    showSpec();
                  }
            }
            onPlantChange={
              runId
                ? undefined
                : (id) =>
                    // A plant's I/O replaces the draft's: that is asked first.
                    specSnap.draft &&
                    id &&
                    id !== specSnap.plantId &&
                    !hasRealTimes(id, plants.data?.items)
                      ? setAskPlant(id)
                      : choosePlant(id)
            }
            plantLocked={
              plantBusy ||
              specSnap.confirming ||
              active ||
              !!runId ||
              archived ||
              (!!specSnap.draft && !spec.sync.editable)
            }
            run={runMatchesPlant || runId || active ? run : null}
            runReadAt={shownRunReadAt}
            action={action}
            start={
              <>
                <WorkspacePaneOpener pane="left" />
                {stageBar}
              </>
            }
            beforeAction={<WorkspacePaneOpener pane="right" icon={BotIcon} />}
          />
        }
        left={left}
        centre={centre}
        bottom={dock}
        right={right}
        narrow={
          runId ? (
            <NarrowRun
              project={project}
              run={storedRun ? run : null}
              live={events.live}
              error={runQ.error}
              onRetry={() => void runQ.refetch()}
              report={reportQ}
              plantName={plantName}
              versionOf={versionOf}
            />
          ) : (
            <NarrowProject project={project} plantName={plantName} versionOf={versionOf} />
          )
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".st,.txt,text/plain"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const opened = await readProgramFile(file);
          if (!opened.ok) {
            toast.error("Could not open the file", { description: opened.message });
            return;
          }
          draft.sync.setSource(opened.source);
        }}
      />
      <ShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        shortcuts={WORKSPACE_SHORTCUTS}
        place="workspace"
      />
      <DraftConflictDialog
        open={conflictOpen && conflict !== null}
        theirs={conflict?.theirs ?? null}
        mine={source}
        baseSource={base?.source ?? ""}
        onClose={() => setConflictOpen(false)}
        onKeepMine={() => {
          setConflictOpen(false);
          void draft.sync.resolveConflict("mine");
        }}
        onUseTheirs={() => {
          setConflictOpen(false);
          void draft.sync.resolveConflict("theirs");
        }}
      />
      <DraftConflictDialog
        open={recoveryCompare && snap.recovery !== null}
        theirs={null}
        mine={snap.recovery?.source ?? ""}
        baseSource={source}
        title="Changes kept in this browser"
        description="Left: your draft. Right: the changes kept in this browser."
        keepLabel="Restore"
        otherLabel="Discard"
        onClose={() => setRecoveryCompare(false)}
        onKeepMine={() => {
          setRecoveryCompare(false);
          draft.sync.restoreRecovery();
        }}
        onUseTheirs={() => {
          setRecoveryCompare(false);
          draft.sync.discardRecovery();
        }}
      />
      <SpecConflictDialog snapshot={specSnap} sync={spec.sync} />
      <AlertDialog
        open={!!replaceProposal}
        onOpenChange={(open) => {
          if (!open) setReplaceProposal(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the plant draft?</AlertDialogTitle>
            <AlertDialogDescription>
              The new proposal replaces the current draft and its parameter edits. Confirmed plants
              and past runs stay available.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep draft</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                !composing ||
                !confirmed ||
                replaceProposal !== lastVersion?.id ||
                !!proposal.blocked ||
                active ||
                archived
              }
              onClick={() => {
                if (replaceProposal) void proposal.write("propose", replaceProposal);
              }}
            >
              Replace draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={askPlant !== null}
        onOpenChange={(open) => (open ? undefined : setAskPlant(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Use {askPlant ? plantName(askPlant) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its inputs, outputs and interlocks replace the ones in your draft. Steps, checks and
              scenarios stay as they are, so they may name tags this plant does not have.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (askPlant) choosePlant(askPlant);
                setAskPlant(null);
              }}
            >
              Use this plant
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your draft?</AlertDialogTitle>
            <AlertDialogDescription>
              The editor goes back to {base ? `v${base.version}` : "an empty program"}. Changes that
              are not saved as a version are lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                ladderEdits.discard();
                void draft.sync.discard();
              }}
            >
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={replaceWith !== null}
        onOpenChange={(open) => (open ? undefined : setReplaceWith(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your draft with v{replaceWith?.version}?</AlertDialogTitle>
            <AlertDialogDescription>
              Your draft has changes that are not saved as a version.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              onClick={async () => {
                const target = replaceWith;
                setReplaceWith(null);
                if (!target) return;
                if (await saveVersion(null)) await loadVersion(target);
              }}
            >
              Save draft as v{(versions[0]?.version ?? 0) + 1}, then open v{replaceWith?.version}
            </AlertDialogAction>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                const target = replaceWith;
                setReplaceWith(null);
                if (!target) return;
                await loadVersion(target);
              }}
            >
              Replace draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

/** Say a message once per key (an assertive announcement must not repeat on re-render). */
function useOnce(message: string | null, key: string | null): string {
  const [said, setSaid] = useState<{ key: string | null; message: string }>({
    key: null,
    message: "",
  });
  if (message && key && said.key !== key) setSaid({ key, message });
  return said.key === key ? said.message : "";
}

function RunNotFound({ projectId, error }: { projectId: string; error: unknown }) {
  if (error && !isNotFound(error)) {
    return (
      <div className="p-4">
        <ErrorState title="Could not load the run" error={error} />
      </div>
    );
  }
  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="Run not found"
      description="It does not exist, or it belongs to an organisation you are not working in. If it is in another of your organisations, switch to it first."
      action={
        <Button variant="outline" asChild>
          <Link href={`/projects/${projectId}`}>Back to the project</Link>
        </Button>
      }
    />
  );
}

function Banner({
  tone,
  icon,
  children,
}: {
  tone: "neutral" | "warning" | "danger";
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5 text-body-sm [&>svg]:size-3.5 [&>svg]:shrink-0",
        tone === "danger" && "border-danger-border bg-danger-surface text-danger-text",
        tone === "warning" && "border-warning-border bg-warning-surface text-warning-text",
        tone === "neutral" && "border-border bg-sunken text-fg",
      )}
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}

/** A file name from the project's name: lower case, words joined by underscores. */
export function fileStem(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "program"
  );
}
