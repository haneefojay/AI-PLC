"use client";

import type { Project } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { MonitorIcon } from "lucide-react";
import Link from "next/link";

import { ErrorState } from "@/components/domain/error-state";
import { AppShell } from "@/components/shell/app-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { plantsQuery } from "@/lib/api/plants";
import { isTerminal, programListQuery, reportQuery, runQuery } from "@/lib/api/runs";
import { formatDateTime } from "@/lib/time";

import { EMPTY_LIVE_RUN } from "./live-run";
import { OutcomeBadge } from "./outcome";
import { mergeLive } from "./run-view";
import { RunsPane } from "./runs-pane";
import { StageTimeline } from "./stage-timeline";
import { useRunEvents } from "./use-run-events";
import { VerificationReport } from "./verification-report";
import { Crumbs } from "./crumbs";

const LARGER_SCREEN = "Open on a larger screen to see traces and edit the program.";

function useNames(projectId: string) {
  const plants = useQuery(plantsQuery);
  const programs = useInfiniteQuery(programListQuery(projectId));
  const versions = programs.data?.pages.flatMap((p) => p.items) ?? [];
  return {
    plantName: (id: string) => plants.data?.items.find((p) => p.id === id)?.name ?? id,
    versionOf: (id: string) => versions.find((v) => v.id === id)?.version,
  };
}

function LargerScreenNote() {
  return (
    <p className="flex items-center gap-2 border-b border-border bg-sunken px-3 py-2 text-body-sm text-fg-muted">
      <MonitorIcon aria-hidden="true" className="size-3.5 shrink-0" />
      {LARGER_SCREEN}
    </p>
  );
}

/** `/projects/[id]` on a phone: the project's name and its run history (design spec §13.9). */
export function PhoneProject({ project }: { project: Project }) {
  const { plantName, versionOf } = useNames(project.id);
  return (
    <AppShell breadcrumb={<Crumbs project={project} runLabel={null} />}>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <h1 className="px-3 pt-3 pb-1 text-headline-md">{project.name}</h1>
        <LargerScreenNote />
        <RunsPane
          projectId={project.id}
          current={null}
          live={EMPTY_LIVE_RUN}
          scenarios={[]}
          programId={null}
          versionOf={versionOf}
          plantName={plantName}
          usage={undefined}
        />
      </div>
    </AppShell>
  );
}

/** `/projects/[id]/runs/[run]` on a phone: read-only, one column (design spec §13.9). */
export function PhoneRun({ project, runId }: { project: Project; runId: string }) {
  const { plantName, versionOf } = useNames(project.id);
  const runQ = useQuery(runQuery(runId));
  const stored = runQ.data ?? null;
  const terminal = stored ? isTerminal(stored.status) : false;
  const events = useRunEvents(stored, { enabled: !!stored && !terminal });
  const run = stored ? mergeLive(stored, events.live) : null;
  const reportQ = useQuery({ ...reportQuery(runId), enabled: !!stored && terminal });
  const version = run ? versionOf(run.program_id) : undefined;
  const runLabel = run ? `Run of ${version ? `v${version}` : "the program"}` : null;

  return (
    <AppShell breadcrumb={<Crumbs project={project} runLabel={runLabel ?? "Run"} />}>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {runQ.isError ? (
          <div className="p-3">
            <ErrorState
              title="Could not load the run"
              error={runQ.error}
              onRetry={() => void runQ.refetch()}
            />
          </div>
        ) : !run ? (
          <div className="flex flex-col gap-2 p-3" aria-busy="true" aria-label="Loading the run">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <>
            <header className="flex flex-col gap-1 border-b border-border px-3 py-3">
              <h1 className="flex items-center gap-2 text-headline-md">
                {runLabel}
                {terminal ? (
                  <OutcomeBadge status={run.status} failureCategory={run.failure_category} />
                ) : null}
              </h1>
              <p className="text-body-sm text-fg-muted">
                {plantName(run.plant_id)} · started {formatDateTime(run.created_at)}
                {run.finished_at ? ` · finished ${formatDateTime(run.finished_at)}` : ""}
              </p>
            </header>
            <LargerScreenNote />
            <div className="border-b border-border px-3 py-3">
              <StageTimeline run={run} vertical />
            </div>
            {reportQ.data ? (
              <VerificationReport report={reportQ.data} timeLimitSeconds={run.time_limit_seconds} />
            ) : terminal && reportQ.isError ? (
              <div className="p-3">
                <ErrorState
                  title="Could not load the report"
                  error={reportQ.error}
                  onRetry={() => void reportQ.refetch()}
                />
              </div>
            ) : (
              <p className="p-3 text-body-md text-fg-muted">
                The report is written when the run finishes.
              </p>
            )}
            <p className="px-3 pb-4">
              <Link
                href={`/projects/${project.id}`}
                className="text-body-md text-primary underline-offset-2 hover:underline"
              >
                Back to the project
              </Link>
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}
