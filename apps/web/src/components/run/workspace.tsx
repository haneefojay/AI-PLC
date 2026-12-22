"use client";

import type { ProgramVersionSummary, Project, Run } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArchiveIcon,
  CircleIcon,
  FileQuestionIcon,
  HistoryIcon,
  LockIcon,
  RotateCcwIcon,
  WifiOffIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  ConnectionIndicator,
  type ConnectionStatus,
} from "@/components/domain/connection-indicator";
import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { countDiagnostics } from "@/components/editor/diagnostics";
import { formatKiB } from "@/components/editor/format";
import { CompileAnnouncement, ProblemsList } from "@/components/editor/problems-list";
import {
  EditorSkeleton,
  StEditor,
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
import { isApiError } from "@/lib/api/errors";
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
import { EMPTY_LIVE_RUN } from "./live-run";
import { shortSha } from "./outcome";
import { NarrowProject, NarrowRun, PhoneProject, PhoneRun } from "./phone-views";
import { ProgramPane } from "./program-pane";
import { RunBar, type RunAction } from "./run-bar";
import { RunLog } from "./run-log";
import {
  defaultScenario,
  failureAnnouncement,
  mergeLive,
  manualPlantId,
  politeAnnouncement,
  runDisabledReason,
  runProgramLabel,
  statusWords,
} from "./run-view";
import { RunsPane } from "./runs-pane";
import { TracePanel, type TraceSource } from "./trace-panel";
import { useProgramDraft, useAutosave } from "./use-program-draft";
import { useRunControl } from "./use-run-control";
import { useRunEvents } from "./use-run-events";
import { VerificationReport, type TraceTarget } from "./verification-report";
import { syncBadge, WorkspaceToolbar, type EditorView } from "./workspace-toolbar";

function isNotFound(error: unknown): boolean {
  return isApiError(error) && (error.code === "not_found" || error.code === "validation_error");
}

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
  const terminal = storedRun ? isTerminal(storedRun.status) : true;
  const events = useRunEvents(storedRun, { enabled: !!storedRun && (!terminal || runId !== null) });
  const run = storedRun ? mergeLive(storedRun, events.live) : null;
  const reportQ = useQuery({ ...reportQuery(shownId ?? ""), enabled: !!storedRun && terminal });
  const report = reportQ.data;

  // Plant: the run's on the run route; else this browser's choice, else the latest run's.
  const plants = useQuery(plantsQuery);
  const [chosenPlant, setChosenPlant] = useState<string | null>(() => readPlant(projectId));
  const plantId = manualPlantId(
    runId ? null : chosenPlant,
    runId ? storedRun : latestRun,
    plants.data?.items,
  );
  const noPlantView = !!runId && !!storedRun && !!plants.data && !plantId;
  const plantQ = useQuery({ ...plantQuery(plantId ?? ""), enabled: !!plantId });
  const plant = plantId ? plantQ.data : null;
  const plantName = (id: string) => plants.data?.items.find((p) => p.id === id)?.name ?? id;
  const versionOf = (id: string) => versions.find((v) => v.id === id)?.version;

  // The run on screen belongs to the plant shown: its results only then.
  const runMatchesPlant = !!run && run.plant_id === plantId;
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
    onVersionSaved: (version) =>
      draft.sync.versionSaved({ id: version.id, source: version.source }),
    onStarted: (started) => {
      if (runId) router.push(`/projects/${projectId}/runs/${started.id}`);
    },
  });

  // --- centre: editor or the read-only version ------------------------------------------------

  const viewingId = runId ? null : searchParams.get("version");
  const viewingQ = useQuery({ ...programQuery(viewingId ?? ""), enabled: !!viewingId });
  const [view, setView] = useState<EditorView>("edit");
  const [diffAgainst, setDiffAgainst] = useState<string | null>(null);
  const diffId = diffAgainst ?? snap.baseProgramId ?? latestSummary?.id ?? null;
  const diffQ = useQuery({ ...programQuery(diffId ?? ""), enabled: view === "diff" && !!diffId });
  const [centreTab, setCentreTab] = useState<"report" | "program">("report");
  const runProgramQ = useQuery({
    ...programQuery(storedRun?.program_id ?? ""),
    enabled: !!runId && !!storedRun?.program_id,
  });

  const editorRef = useRef<StEditorHandle>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const problemsTabRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelsRef = useRef<WorkspacePanels>(null);
  const wide = useMediaQuery(WORKSPACE_WIDE_ENOUGH_QUERY);
  const [cursorAt, setCursorAt] = useState<CursorPosition | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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
  });
  const startRun = () => {
    if (archived || control.starting || disabledReason !== null || !plantId) return;
    void control.start(source, plantId);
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
  else
    action = {
      kind: "run",
      disabledReason,
      onRun: startRun,
      label: runId ? "Run your draft" : "Run",
      tooltip: `Save the editor as a version and verify it against ${plant?.definition.name ?? "the plant"} (Ctrl Shift Enter)`,
    };

  const saveVersion = async (label: string | null) => {
    if (archived || savingVersion || snap.status !== "ready") return;
    setSavingVersion(true);
    const known = new Set(versions.map((v) => v.id));
    try {
      const version = await saveProgram(projectId, { source, label });
      await draft.sync.versionSaved({ id: version.id, source: version.source });
      await programs.refetch();
      toast(
        known.has(version.id)
          ? `Already saved as v${version.version}`
          : `Saved as v${version.version}`,
      );
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) {
        toast.error("Could not save the version", {
          description: isApiError(error) ? error.message : undefined,
        });
      }
    } finally {
      setSavingVersion(false);
    }
  };

  const openVersion = (v: ProgramVersionSummary) => {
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
    draft.sync.loadVersion({ id: target.id, source: target.source });
    closeVersion();
  };
  const editVersion = (v: ProgramVersionSummary) => {
    if (edited) setReplaceWith(v);
    else void loadVersion(v);
  };
  // A version's text, from the cache or the API.
  const fetchVersion = (id: string) =>
    queryClient.fetchQuery(programQuery(id)).catch(() => {
      toast.error("Could not open the version");
      return null;
    });

  const focusProblems = () => {
    setDockTab("problems");
    panelsRef.current?.expand("bottom");
    requestAnimationFrame(() => (problemsRef.current ?? problemsTabRef.current)?.focus());
  };

  // --- keyboard (design spec §13.12) --------------------------------------------------------------

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !wide) return; // the narrow view is read-only
    const inEditor = event.target instanceof Element && event.target.closest(".monaco-editor");
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.shiftKey && event.key === "Enter" && !inEditor) {
      event.preventDefault();
      startRun();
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
    } else if (
      event.altKey &&
      event.shiftKey &&
      (event.code === "Digit1" || event.code === "Digit2")
    ) {
      event.preventDefault();
      const first = event.code === "Digit1";
      if (runId) setCentreTab(first ? "report" : "program");
      else setView(first ? "edit" : "diff");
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

  const polite = run ? politeAnnouncement(run) : "";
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
        onSelectProblem={(d) => editorRef.current?.revealPosition(d.line ?? null, d.column)}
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
      plant={plantId ? plant : null}
      plantError={plantQ.error}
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

  const editorBanner = archived ? (
    <Banner tone="warning" icon={<ArchiveIcon aria-hidden="true" />}>
      Archived projects are read-only. Restore it to edit or run.
    </Banner>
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
          versions={versions}
          diffAgainst={diffId}
          onDiffAgainstChange={setDiffAgainst}
          sync={sync}
          onSyncClick={snap.sync.kind === "conflict" ? () => setConflictOpen(true) : undefined}
          compileBadge={compileBadge}
          canSave={!archived && source.trim() !== ""}
          saving={savingVersion}
          onSaveVersion={(label) => void saveVersion(label)}
          canCompile={compile.canCompile && !compile.compiling && !archived}
          compiling={compile.compiling}
          onCompile={compile.compile}
          autosave={autosave}
          onAutosaveChange={setAutosave}
          canDiscard={snap.revision > 0 || edited}
          onDiscard={() => setConfirmDiscard(true)}
          onOpenFile={() => fileInputRef.current?.click()}
          onShowShortcuts={() => setShortcutsOpen(true)}
        />
        <StEditor
          ref={editorRef}
          path={`project/${projectId}/draft`}
          value={source}
          onChange={archived ? undefined : (value) => draft.sync.setSource(value)}
          mode={archived ? "readonly" : view === "diff" && diffQ.data ? "diff" : "edit"}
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
          banner={editorBanner}
        />
      </>
    );

  let centre: ReactNode;
  if (runId) {
    const rp = runProgramQ.data;
    const missingProgram = storedRun && !storedRun.program_id;
    centre = (
      <Tabs
        value={centreTab}
        onValueChange={(v) => setCentreTab(v as "report" | "program")}
        className="flex h-full min-h-0 flex-col gap-0 bg-panel"
      >
        <div className="flex h-9 shrink-0 items-end gap-2 border-b border-border px-2">
          <TabsList variant="line" aria-label="Run" className="h-9 border-b-0">
            <TabsTrigger value="report" aria-keyshortcuts="Alt+Shift+1">
              Report
            </TabsTrigger>
            <TabsTrigger value="program" aria-keyshortcuts="Alt+Shift+2">
              Program {rp ? `v${rp.version}` : ""}
            </TabsTrigger>
          </TabsList>
          {rp ? (
            <span
              className="ml-auto flex h-9 items-center font-mono text-code-sm text-fg-muted"
              title={rp.sha256}
            >
              v{rp.version} · sha256 {shortSha(rp.sha256)}…
            </span>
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
              onShowInTrace={plantId ? showInTrace : undefined}
            />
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
            <StEditor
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
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-2">
          <span className="font-mono text-code-md">{v ? `v${v.version}` : "…"}</span>
          {v?.label ? <span className="truncate text-body-sm text-fg-muted">{v.label}</span> : null}
          <span className="font-mono text-code-sm text-fg-muted" title={v?.sha256}>
            {v ? shortSha(v.sha256) : ""}
          </span>
          <div className="ml-auto flex items-center gap-2">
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
        ) : v ? (
          <StEditor
            path={`program/${v.id}`}
            value={v.source}
            mode="readonly"
            ariaLabel={`Structured Text: v${v.version} (read-only)`}
            banner={
              <Banner tone="neutral" icon={<LockIcon aria-hidden="true" />}>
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

  const dock = (
    <EvidenceDock
      tab={dockTab}
      onTabChange={setDockTab}
      runLabel={runMatchesPlant ? runLabel : null}
      scenarioSelect={scenarioSelect}
      noPlantView={noPlantView}
      plant={plantId ? plant : null}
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
      trace={
        plant ? (
          <TracePanel
            key={`${run?.id ?? "none"}:${scenario}:${traceSource.kind}:${seek?.nonce ?? 0}`}
            plant={plant}
            source={traceSource}
            initialMs={seek?.ms}
            cursor={cursor}
          />
        ) : (
          <p className="p-3 text-body-md text-fg-muted">
            {noPlantView
              ? "This run has no plant trace."
              : "Choose a plant in the run bar to see its trace."}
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

  const right = (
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
          <StatusBarItem className="border-r-0 border-l">Structured Text</StatusBarItem>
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
            <StatusBarItem className="border-r-0 border-l">
              {plant.definition.name} · level 3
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
        verifying={active || runId !== null}
        top={
          <RunBar
            plants={plants.data?.items ?? null}
            plantId={plantId}
            onPlantChange={
              runId
                ? undefined
                : (id) => {
                    setChosenPlant(id);
                    writePlant(projectId, id);
                    control.clearRefused();
                  }
            }
            plantLocked={active || !!runId || archived}
            run={runMatchesPlant || runId ? run : null}
            action={action}
            start={<WorkspacePaneOpener pane="left" />}
            beforeAction={<WorkspacePaneOpener pane="right" icon={HistoryIcon} />}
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
            <AlertDialogAction variant="destructive" onClick={() => void draft.sync.discard()}>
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
                await saveVersion(null);
                await loadVersion(target);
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
