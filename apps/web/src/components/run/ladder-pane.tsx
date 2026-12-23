"use client";

import type { FailureCategory, LadderModel, ProgramLadder, RunStatus } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { MinusIcon, MoveHorizontalIcon, PlusIcon, PrinterIcon } from "lucide-react";
import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { DraftLabel } from "@/components/domain/draft-label";
import { ScriptedLabel, scriptedWords, type Scripted } from "@/components/domain/scripted-label";
import { ErrorState } from "@/components/domain/error-state";
import { StatusBadge } from "@/components/domain/status-badge";
import {
  clampZoom,
  LadderDiagram,
  MAX_ZOOM,
  MIN_ZOOM,
  type LadderDiagramHandle,
} from "@/components/ladder/ladder-diagram";
import { changedLines, editedTimes, timeLine } from "@/components/ladder/ladder-edit";
import { LadderEditPanel } from "@/components/ladder/ladder-edit-panel";
import {
  rungElements,
  rungRefs,
  timeOf,
  type LadderSelection,
} from "@/components/ladder/ladder-model";
import type { ReadValue } from "@/components/ladder/ladder-power";
import { LadderPrint } from "@/components/ladder/ladder-print";
import { StStrip, type StripLine } from "@/components/ladder/st-strip";
import { formatSeconds } from "@/components/trace/trace-math";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { programLadderQuery } from "@/lib/api/ladder";
import { programQuery, runInternalsQuery, runListQuery, runTraceQuery } from "@/lib/api/runs";

import { useTraceCursor, type CursorStore } from "./cursor-store";
import {
  readIndexAt,
  storedInternals,
  type InternalsLog,
  type InternalsSnapshot,
} from "./internals-log";
import { selectedLines, useLadderSelection, type LadderSelectionStore } from "./ladder-selection";
import { OutcomeBadge, outcomeLook } from "./outcome";
import type { LadderEdits } from "./use-ladder-edits";

/** Where the power flow comes from: a run of this very program, or why there is none. */
export type PowerFlow =
  | { kind: "none"; message: string }
  /**
   * `label` names the run and its scenario; the values are those at the dock's trace cursor.
   * `stored` is the trace the dock reads, null while the run is live. `live` is what the PLC
   * holds inside meanwhile.
   */
  | {
      kind: "run";
      label: string;
      stored: { runId: string; scenario: string } | null;
      live: InternalsLog | null;
    };

export interface LadderPaneProps {
  projectId: string;
  projectName: string;
  /** The program version drawn. */
  program: { id: string; version: number; sha256: string; scripted: Scripted };
  flow: PowerFlow;
  cursor: CursorStore;
  selection: LadderSelectionStore;
  /** Opens the ST on the selected rung, whose first line this is. */
  onShowInSt: (line: number) => void;
  banner?: ReactNode;
  /** The draft's ladder can be edited; a read-only version or a run has none. */
  editing?: {
    edits: LadderEdits;
    /** Why it cannot be edited now. */
    disabledReason: string | null;
    onSave: () => void;
    saving: boolean;
  };
  /** Why this ladder is never edited here, said when something is selected. */
  readOnlyReason?: string;
  /** Where no toolbar above carries it (the run route). */
  draftLabel?: boolean;
  /**
   * On the report: this run's own outcome, in place of the version's latest run. The report prints
   * its own copy, so this one has neither a print button nor a printout.
   */
  outcome?: { status: RunStatus; failureCategory: FailureCategory | null };
}

const ZOOM_KEY = "zoralogic-ladder-zoom";

function readZoom(): number {
  try {
    const stored = Number(localStorage.getItem(ZOOM_KEY));
    return stored ? clampZoom(stored) : 1;
  } catch {
    return 1;
  }
}

/** The ladder view of one program version (design spec §15). */
export function LadderPane(props: LadderPaneProps) {
  const query = useQuery(programLadderQuery(props.program.id));
  if (query.isError && !query.data) {
    return (
      <>
        {props.banner}
        <div className="p-4">
          <ErrorState
            title="Could not load the ladder"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      </>
    );
  }
  if (!query.data) return <LadderSkeleton />;
  if (!query.data.ladder || !query.data.source_map) {
    return (
      <p className="p-4 text-body-md text-fg-muted">
        This version was written as Structured Text, so it has no ladder.
      </p>
    );
  }
  return <Loaded {...props} ladder={query.data.ladder} stored={query.data} />;
}

const NOTHING = () => {};

/** The ladder of a run in a window too narrow for the workspace: read-only (design spec §15.9). */
export function NarrowLadder({ programId }: { programId: string }) {
  const program = useQuery(programQuery(programId));
  const isLadder = program.data?.source_kind === "ladder";
  const query = useQuery({ ...programLadderQuery(programId), enabled: isLadder });
  const [selection, setSelection] = useState<LadderSelection | null>(null);
  if (!program.data || !isLadder) return null;
  const ladder = query.data?.ladder;
  return (
    <section aria-label="Ladder" className="flex flex-col gap-2 border-b border-border py-3">
      <div className="flex flex-wrap items-center gap-2 px-3">
        <h2 className="text-title-sm">Ladder of v{program.data.version}</h2>
        <DraftLabel />
        <ScriptedLabel scripted={program.data.scripted} />
      </div>
      {ladder ? (
        <LadderDiagram
          model={ladder}
          label={`Ladder of ${ladder.name}, v${program.data.version}`}
          read={null}
          selection={selection}
          onSelect={setSelection}
          zoom={1}
          onZoom={NOTHING}
        />
      ) : query.isError ? (
        <div className="px-3">
          <ErrorState
            title="Could not load the ladder"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      ) : (
        <LadderSkeleton />
      )}
    </section>
  );
}

export function LadderSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading the ladder"
      className="flex flex-1 flex-col gap-8 border-t border-border p-6"
    >
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <Skeleton className="h-3 w-64" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

function Loaded({
  ladder: saved,
  stored,
  projectId,
  projectName,
  program,
  flow,
  cursor,
  selection: selectionStore,
  onShowInSt,
  banner,
  draftLabel,
  editing,
  readOnlyReason,
  outcome,
}: LadderPaneProps & { ladder: LadderModel; stored: ProgramLadder }) {
  const edits = editing?.edits;
  const edited = edits?.model ?? null;
  const ladder = edited ?? saved;
  const diagram = useRef<LadderDiagramHandle>(null);
  const [zoom, setZoomState] = useState(readZoom);
  const setZoom = (next: number) => {
    setZoomState(next);
    try {
      localStorage.setItem(ZOOM_KEY, String(next));
    } catch {
      // Storage blocked: the zoom lasts for this page only.
    }
  };
  const chosen = useLadderSelection(selectionStore);
  // A selection made in another version of the program may name a rung this one does not have.
  const selection = chosen && ladder.rungs.some((r) => r.id === chosen.rung) ? chosen : null;

  const at = useTraceCursor(cursor);
  const snapshot = flow.kind === "run" && !edited ? (at.store?.getSnapshot() ?? null) : null;
  const hasSample = !!snapshot && at.index < snapshot.t.length;
  const recorded = flow.kind === "run" ? flow.stored : null;
  const internals = useInternals(flow.kind === "run" ? flow : null);
  const moment = hasSample ? snapshot.t[at.index] : 0;
  const readAt = internals && hasSample ? readIndexAt(internals, moment) : null;
  // One moment for the whole ladder (internal-values.md §4): every value from the same read, or,
  // where there is none, the plant's I/O and "not recorded" for everything inside the PLC.
  const read: ReadValue | null = !hasSample
    ? null
    : internals && readAt !== null
      ? (ref) => internals.columns.get(ref)?.[readAt] ?? null
      : (ref) => snapshot.byName.get(ref)?.values[at.index] ?? null;
  const refs = useMemo(() => [...new Set(ladder.rungs.flatMap(rungRefs))], [ladder]);
  const missing = read !== null && refs.some((ref) => read(ref) === null);

  // The dock's own query, to say here when it failed.
  const trace = useQuery({
    ...runTraceQuery(recorded?.runId ?? "", recorded?.scenario ?? ""),
    enabled: recorded !== null,
  });

  // The version's own latest run says whether it is verified, whatever run is on screen.
  const runs = useInfiniteQuery({ ...runListQuery(projectId, program.id), enabled: !outcome });
  const newest = runs.data?.pages[0]?.items[0];
  const latest =
    outcome ??
    (newest ? { status: newest.status, failureCategory: newest.failure_category } : null);
  const status = latest ? outcomeLook(latest.status, latest.failureCategory).word : "Not verified";

  const faults = edits?.faults;
  const problems = useMemo(() => {
    const byRung = new Map<string, string[]>();
    for (const { rung, message } of faults ?? []) {
      if (rung) byRung.set(rung, [...(byRung.get(rung) ?? []), message]);
    }
    return byRung;
  }, [faults]);
  const stripLines = editedStripLines(selection, stored, edits);

  const words = edited
    ? "Edited since it was saved. Run it to see its power flow."
    : flow.kind === "none"
      ? flow.message
      : hasSample
        ? `${flow.label} · ${formatSeconds(snapshot.t[at.index])} s`
        : trace.isError
          ? "Could not load the recorded values. Try again in the Trace tab."
          : "Waiting for the recorded values…";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {banner}
      <div className="@container/ladder shrink-0 border-b border-border bg-panel">
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-0.5">
          {draftLabel ? <DraftLabel className="shrink-0" /> : null}
          {latest && !edited ? (
            <OutcomeBadge status={latest.status} failureCategory={latest.failureCategory} />
          ) : (
            <StatusBadge
              tone="warning"
              label={runs.isPending && !edited ? "Checking…" : "Not verified"}
            />
          )}
          <span data-testid="ladder-flow" className="min-w-0 text-body-sm text-fg-muted">
            {words}
          </span>
          {read ? <Legend missing={missing} /> : null}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <BarButton
              label="Zoom out (−)"
              onClick={() => setZoom(clampZoom(zoom - 0.1))}
              disabled={zoom <= MIN_ZOOM}
            >
              <MinusIcon aria-hidden="true" />
            </BarButton>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Zoom to 100 % (0)"
              className="h-6 w-12 rounded-sm text-center font-mono text-code-sm hover:bg-sunken"
            >
              {Math.round(zoom * 100)} %
            </button>
            <BarButton
              label="Zoom in (+)"
              onClick={() => setZoom(clampZoom(zoom + 0.1))}
              disabled={zoom >= MAX_ZOOM}
            >
              <PlusIcon aria-hidden="true" />
            </BarButton>
            <BarButton
              label="Fit width"
              onClick={() => diagram.current && setZoom(diagram.current.fitZoom())}
            >
              <MoveHorizontalIcon aria-hidden="true" />
            </BarButton>
            {outcome ? null : (
              <BarButton label="Print the ladder (A4 landscape)" onClick={() => window.print()}>
                <PrinterIcon aria-hidden="true" />
              </BarButton>
            )}
          </div>
        </div>
      </div>
      <LadderDiagram
        ref={diagram}
        model={ladder}
        label={`Ladder of ${ladder.name}, v${program.version}`}
        read={read}
        selection={selection}
        onSelect={selectionStore.set}
        zoom={zoom}
        onZoom={setZoom}
        edited={edits?.elements}
        problems={problems}
        className="min-h-0 flex-1"
      />
      {editing && edits ? (
        <LadderEditPanel
          model={ladder}
          selection={selection}
          disabledReason={editing.disabledReason}
          onEdit={edits.edit}
          edits={edits.count}
          check={edits.check}
          onRetryCheck={edits.retryCheck}
          faults={edits.faults}
          onDiscard={edits.discard}
          onSave={editing.onSave}
          saving={editing.saving}
        />
      ) : selection && readOnlyReason ? (
        <p className="shrink-0 border-t border-border bg-panel px-2 py-1.5 text-body-sm text-fg-muted">
          {readOnlyReason}
        </p>
      ) : null}
      <StStrip
        model={ladder}
        source={stored.source}
        sourceMap={stored.source_map ?? []}
        selection={selection}
        lines={stripLines}
        onShowInSt={() => {
          const lines = selectedLines(selection, stored.source_map);
          if (lines) onShowInSt(lines[0]);
        }}
      />
      {outcome ? null : (
        <LadderPrint
          model={ladder}
          project={projectName}
          version={edited ? `v${program.version}, edited` : `v${program.version}`}
          hash={edited ? null : program.sha256}
          status={edited ? "Not verified" : status}
          scripted={scriptedWords(program.scripted)}
        />
      )}
    </div>
  );
}

const subscribeNothing = () => () => {};
const none = () => null;

/** The reads behind the ladder: the live ones, or the finished run's. Null when there are none. */
function useInternals(flow: Extract<PowerFlow, { kind: "run" }> | null): InternalsSnapshot | null {
  const live = flow?.live ?? null;
  const stored = flow?.stored ?? null;
  const query = useQuery({
    ...runInternalsQuery(stored?.runId ?? "", stored?.scenario ?? ""),
    enabled: stored !== null,
  });
  const reads = useSyncExternalStore<InternalsSnapshot | null>(
    live?.subscribe ?? subscribeNothing,
    live?.getSnapshot ?? none,
    none,
  );
  const record = query.data;
  const finished = useMemo(() => (record ? storedInternals(record) : null), [record]);
  return stored ? finished : reads;
}

/** The selected rung's lines as an edit leaves them, or undefined when they are as saved. */
function editedStripLines(
  selection: LadderSelection | null,
  stored: ProgramLadder,
  edits: LadderEdits | undefined,
): readonly StripLine[] | undefined {
  const preview = edits?.preview;
  if (!selection || !preview || !edits.elements.has(selection.rung)) return undefined;
  const before = selectedLines(selection, stored.source_map);
  const after = selectedLines(selection, preview.source_map);
  if (!before || !after) return undefined;
  // A named time stands with the declarations, so its line is shown above the rung's own.
  const rung = stored.ladder?.rungs.find((r) => r.id === selection.rung);
  const changed =
    stored.ladder && edits.model ? editedTimes(stored.ladder, edits.model) : new Set<string>();
  const used = new Set((rung ? rungElements(rung) : []).map(timeOf));
  const times = [...changed]
    .filter((name) => used.has(name))
    .flatMap((name) => {
      const from = timeLine(stored.source, name);
      const to = timeLine(preview.source, name);
      if (!from || !to) return [];
      return changedLines(
        { source: stored.source, from, to: from },
        { source: preview.source, from: to, to },
      );
    });
  return [
    ...times,
    ...changedLines(
      { source: stored.source, from: before[0], to: before[1] },
      { source: preview.source, from: after[0], to: after[1] },
    ),
  ];
}

/** The line styles in words. The dashed one is listed when something was not recorded. */
function Legend({ missing }: { missing: boolean }) {
  return (
    <ul
      aria-label="Power flow"
      className="flex flex-wrap items-center gap-x-3 text-body-sm text-fg-muted"
    >
      {(
        [
          ["on", "stroke-energised", 3, undefined],
          ["off", "stroke-fg-muted", 1.5, undefined],
          ["not recorded in this run", "stroke-fg-muted", 1.5, "3 3"],
        ] as const
      )
        .slice(0, missing ? 3 : 2)
        .map(([word, className, width, dash]) => (
          <li key={word} className="flex items-center gap-1">
            <svg width="18" height="8" aria-hidden="true">
              <path d="M0 4H18" className={className} strokeWidth={width} strokeDasharray={dash} />
            </svg>
            {word}
          </li>
        ))}
    </ul>
  );
}

function BarButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
