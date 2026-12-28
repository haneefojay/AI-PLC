"use client";

import dynamic from "next/dynamic";
import type { PlantDetail } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useMemo } from "react";

import { ErrorState } from "@/components/domain/error-state";
import { EnlargePlant } from "@/components/plant/enlarge-plant";
import { activeFaultIds, faultTarget, plantModel } from "@/components/plant/plant-model";
import { PlantView } from "@/components/plant/plant-view";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PlaybackControls } from "@/components/trace/playback-controls";
import { formatSeconds, signalContext } from "@/components/trace/trace-math";
import { TraceStore, useTraceSnapshot } from "@/components/trace/trace-store";
const TraceViewer = dynamic(
  () => import("@/components/trace/trace-viewer").then((m) => m.TraceViewer),
  { loading: () => <p role="status">Loading chart…</p> },
);
import { usePlayback } from "@/components/trace/use-playback";
import { runTraceQuery } from "@/lib/api/runs";

import type { CursorStore } from "./cursor-store";

/** Where the dock's trace comes from (design spec §13.6). */
export type TraceSource =
  | { kind: "none"; message: string }
  /** The run is live and this scenario is streaming or streamed. */
  | { kind: "live"; store: TraceStore }
  /** The run has finished: the stored trace, which is what was judged. */
  | { kind: "stored"; runId: string; scenario: string };

export interface TracePanelProps {
  plant: PlantDetail;
  source: TraceSource;
  /** Start with the cursor here (Show in trace). */
  initialMs?: number;
  cursor: CursorStore;
}

/** F2's trace viewer, playback controls and plant view for one scenario of a run. */
export function TracePanel(props: TracePanelProps) {
  const { source } = props;
  if (source.kind === "none") {
    return (
      <div className="flex h-full flex-col">
        <p className="p-3 text-body-md text-fg-muted">{source.message}</p>
      </div>
    );
  }
  if (source.kind === "live") return <TraceLoaded {...props} store={source.store} />;
  return <StoredTrace {...props} runId={source.runId} scenario={source.scenario} />;
}

function StoredTrace(props: TracePanelProps & { runId: string; scenario: string }) {
  const query = useQuery(runTraceQuery(props.runId, props.scenario));
  const store = useMemo(() => (query.data ? TraceStore.fromTrace(query.data) : null), [query.data]);
  if (query.isPending) {
    return (
      <div
        className="flex h-full flex-col gap-2 p-3"
        aria-busy="true"
        aria-label="Loading the trace"
      >
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-full w-full" />
      </div>
    );
  }
  if (!store) {
    return (
      <div className="p-3">
        <ErrorState
          title={`Could not load the trace for ${props.scenario}`}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }
  return <TraceLoaded {...props} store={store} />;
}

function TraceLoaded({
  plant: detail,
  store,
  initialMs,
  cursor,
}: TracePanelProps & { store: TraceStore }) {
  const def = detail.definition;
  const plant = useMemo(() => plantModel(def), [def]);
  const context = useMemo(() => signalContext(def.io, def.components), [def]);
  const snapshot = useTraceSnapshot(store);
  const playback = usePlayback(snapshot, { initialMs });
  const ms = snapshot.t[playback.cursorIndex] ?? 0;
  const active = activeFaultIds(snapshot.events, ms);

  // Publish the cursor for the Program pane's I/O list.
  const faultedKey = active.join("|");
  useEffect(() => {
    const faulted = new Set<string>();
    for (const id of faultedKey ? faultedKey.split("|") : []) {
      const fault = plant.faults.get(id);
      const tag = fault ? faultTarget(fault, plant) : null;
      if (tag) faulted.add(tag);
    }
    cursor.set({ store, index: playback.cursorIndex, faulted });
  }, [cursor, store, playback.cursorIndex, faultedKey, plant]);
  useEffect(() => () => cursor.clear(), [cursor]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PlaybackControls playback={playback} snapshot={snapshot} />
      <div className="flex min-h-0 flex-1 items-stretch border-t border-border">
        {/* A level 1 run has scripted inputs and no plant to draw (design spec §14.4). */}
        {def.components.length ? (
          <section
            aria-label="Plant"
            className="flex w-[var(--plant,320px)] shrink-0 flex-col border-r border-border bg-panel"
          >
            <header className="flex h-7 shrink-0 items-center gap-2 border-b border-border px-2 text-body-sm">
              <h3 className="text-title-sm">Plant</h3>
              <span className="text-fg-muted">at {formatSeconds(playback.cursorMs)} s</span>
              {active.length ? (
                <Badge variant="warning">
                  <TriangleAlertIcon aria-hidden="true" />
                  {active.length} {active.length === 1 ? "fault" : "faults"} injected
                </Badge>
              ) : null}
              <div className="ml-auto">
                <EnlargePlant
                  plant={plant}
                  snapshot={snapshot}
                  cursorMs={playback.cursorMs}
                  faults={active.length}
                />
              </div>
            </header>
            <div className="min-h-0 flex-1 p-1.5">
              {snapshot.t.length ? (
                <PlantView plant={plant} snapshot={snapshot} cursorMs={playback.cursorMs} />
              ) : (
                <p className="p-2 text-body-sm text-fg-muted">Waiting for the first samples…</p>
              )}
            </div>
          </section>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          {def.components.length ? null : (
            <p className="border-b border-border px-2 py-1 text-body-sm text-fg-muted">
              No plant: scripted inputs only
            </p>
          )}
          <TraceViewer
            snapshot={snapshot}
            playback={playback}
            context={context}
            className="flex-1"
          />
        </div>
      </div>
    </div>
  );
}
