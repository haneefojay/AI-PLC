"use client";

import type { Run, Usage } from "@aiplc/ts-contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  BotIcon,
  CircleCheckIcon,
  CircleIcon,
  HistoryIcon,
  LoaderCircleIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { ScriptedLabel } from "@/components/domain/scripted-label";
import { WorkspacePaneToggle } from "@/components/shell/workspace-layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isTerminal, runListQuery } from "@/lib/api/runs";
import { formatDateTime, formatTime, relativeTime, useNowMinute } from "@/lib/time";
import { cn } from "@/lib/utils";

import type { LiveRun } from "./live-run";
import { formatClock, OutcomeBadge } from "./outcome";
import { runProgramLabel } from "./run-view";

/** A scenario's state in the current run card (design spec §13.8). */
export type ScenarioRunState = "pending" | "running" | "passed" | "failed" | "not_run";

export interface RunsPaneProps {
  projectId: string;
  /** The run shown as "Current run" (an active one), or null. */
  current: Run | null;
  /** Its live events, for the per-scenario states. */
  live: LiveRun;
  /** The plant's scenarios in plant order, for the current run card. */
  scenarios: readonly { id: string }[];
  /** The run open on the run route, marked in the history. */
  selectedRunId?: string | null;
  /** The version open in the editor, for the "Only this version" filter. */
  programId: string | null;
  versionOf: (programId: string) => number | undefined;
  plantName: (plantId: string) => string;
  usage: Usage | undefined;
  /** Back to the Agent pane (design spec §14.2); left out where there is none. */
  onShowAgent?: () => void;
}

export function scenarioStates(
  run: Pick<Run, "status">,
  live: LiveRun,
  scenarios: readonly { id: string }[],
): { id: string; state: ScenarioRunState }[] {
  const seen = new Map(live.scenarios.map((s) => [s.id, s.state]));
  const finished = isTerminal(run.status);
  return scenarios.map(({ id }) => {
    const state = seen.get(id);
    if (state === "passed" || state === "failed") return { id, state };
    if (state === "running") return { id, state: finished ? "not_run" : "running" };
    return { id, state: finished ? "not_run" : "pending" };
  });
}

/** The right pane in F4: the current run and the run history (design spec §13.8). */
export function RunsPane(props: RunsPaneProps) {
  const { usage } = props;
  const runs = usage?.runs;
  const none = runs ? runs.remaining_today === 0 : false;
  return (
    <section aria-labelledby="runs-pane-title" className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 id="runs-pane-title" className="text-title-sm">
          Runs
        </h2>
        <div className="ml-auto flex items-center gap-1">
          {runs ? (
            <span
              className={cn(
                "flex items-center gap-1 text-body-sm",
                none ? "text-warning-text" : "text-fg-muted",
              )}
            >
              {none ? <TriangleAlertIcon aria-hidden="true" className="size-3.5" /> : null}
              {runs.used_today} of {runs.daily_limit} today
              {none ? ` · next at ${formatTime(runs.resets_at)}` : ""}
            </span>
          ) : null}
          {props.onShowAgent ? (
            <Button size="xs" variant="ghost" onClick={props.onShowAgent}>
              <BotIcon aria-hidden="true" />
              Agent
            </Button>
          ) : null}
          <WorkspacePaneToggle pane="right" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {props.current ? <CurrentRun {...props} current={props.current} /> : null}
        <History {...props} />
      </div>
    </section>
  );
}

function CurrentRun({
  current,
  live,
  scenarios,
  versionOf,
  plantName,
  projectId,
}: RunsPaneProps & { current: Run }) {
  const program = runProgramLabel(current, versionOf, "history");
  const states = scenarioStates(current, live, scenarios);
  return (
    <section aria-labelledby="current-run-title" className="border-b border-border px-3 py-2">
      <div className="flex items-center gap-2">
        <h3 id="current-run-title" className="text-label-md text-fg-muted">
          Current run
        </h3>
        <OutcomeBadge status={current.status} failureCategory={current.failure_category} />
        <ScriptedLabel scripted={current.scripted} />
      </div>
      <p className="mt-1 text-body-md">
        <Link
          href={`/projects/${projectId}/runs/${current.id}`}
          className="underline-offset-2 hover:underline"
        >
          {program} · {plantName(current.plant_id)}
        </Link>
        {current.status === "queued" && current.queue_position ? (
          <span className="text-fg-muted"> · position {current.queue_position} in the queue</span>
        ) : null}
      </p>
      <ul className="mt-2 flex flex-col gap-1" aria-label="Scenarios">
        {states.map(({ id, state }) => (
          <li key={id} className="flex items-center gap-2 text-body-sm">
            <ScenarioMark state={state} />
            <span className="font-mono text-code-md">{id}</span>
            <span className="ml-auto text-fg-muted">{SCENARIO_WORDS[state]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SCENARIO_WORDS: Record<ScenarioRunState, string> = {
  pending: "Pending",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  not_run: "Not run",
};

function ScenarioMark({ state }: { state: ScenarioRunState }) {
  const cls = "size-3.5 shrink-0";
  switch (state) {
    case "running":
      return (
        <LoaderCircleIcon
          aria-hidden="true"
          className={cn(cls, "animate-spin text-fg motion-reduce:animate-none")}
        />
      );
    case "passed":
      return <CircleCheckIcon aria-hidden="true" className={cn(cls, "text-success-text")} />;
    case "failed":
      return <OctagonXIcon aria-hidden="true" className={cn(cls, "text-danger-text")} />;
    default:
      return <CircleIcon aria-hidden="true" className={cn(cls, "text-fg-muted")} />;
  }
}

function History({
  projectId,
  programId,
  selectedRunId,
  versionOf,
  plantName,
  current,
}: RunsPaneProps) {
  const [onlyThis, setOnlyThis] = useState(false);
  const filter = onlyThis ? programId : null;
  const query = useInfiniteQuery(runListQuery(projectId, filter));
  const now = useNowMinute();
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section aria-labelledby="run-history-title" className="flex flex-col">
      <div className="flex h-8 items-center gap-2 px-3">
        <h3 id="run-history-title" className="text-label-md text-fg-muted">
          History
        </h3>
        {programId ? (
          <label className="ml-auto flex items-center gap-1.5 text-body-sm text-fg-muted">
            <input
              type="checkbox"
              checked={onlyThis}
              onChange={(event) => setOnlyThis(event.target.checked)}
              className="size-3.5 accent-primary"
            />
            Only this version
          </label>
        ) : null}
      </div>
      {query.isPending ? (
        <div className="flex flex-col gap-2 px-3 pb-3" aria-busy="true" aria-label="Loading runs">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : query.isError && !items.length ? (
        <ErrorState
          title="Could not load the runs"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          className="px-3"
        />
      ) : !items.length ? (
        <EmptyState
          icon={HistoryIcon}
          title={onlyThis ? "No runs of this version" : "No runs yet"}
          description="Run verifies your program against the plant you choose."
        />
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => {
            // The live run is newer than the list it was fetched in.
            const run = current?.id === item.id ? current : item;
            const program = runProgramLabel(run, versionOf, "history");
            const failedNote =
              run.status === "failed" && run.failure_category === "assertions_failed";
            const duration =
              run.started_at && run.finished_at
                ? formatClock((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000)
                : null;
            return (
              <li key={run.id}>
                <Link
                  href={`/projects/${projectId}/runs/${run.id}`}
                  aria-current={run.id === selectedRunId ? "page" : undefined}
                  className={cn(
                    "flex flex-col gap-0.5 border-t border-border px-3 py-1.5 hover:bg-sunken focus-visible:-outline-offset-2",
                    run.id === selectedRunId && "bg-sunken",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <OutcomeBadge status={run.status} failureCategory={run.failure_category} />
                    <span className="min-w-0 truncate text-body-md">
                      {program} · {plantName(run.plant_id)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-body-sm text-fg-muted">
                    <time dateTime={run.created_at} title={formatDateTime(run.created_at)}>
                      {relativeTime(run.created_at, now)}
                    </time>
                    {duration ? <span className="font-mono tabular-nums">{duration}</span> : null}
                    <ScriptedLabel scripted={run.scripted} />
                    {failedNote ? (
                      <span className="text-danger-text">assertions failed</span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage ? (
        <div className="border-t border-border px-3 py-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
