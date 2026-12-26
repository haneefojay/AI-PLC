"use client";

import type { Project, Run, RunReport } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { MonitorIcon } from "lucide-react";
import Link from "next/link";

import { AgentRounds, ProgramExplanation } from "@/components/agent/agent-rounds";
import { NO_PLANT, specVersionLabel } from "@/components/agent/agent-view";
import { PhoneSpec } from "@/components/agent/phone-agent";
import { useAgentRun } from "@/components/agent/use-agent-run";
import { ErrorState } from "@/components/domain/error-state";
import { AppShell } from "@/components/shell/app-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { plantsQuery } from "@/lib/api/plants";
import { isTerminal, programListQuery, reportQuery, runQuery } from "@/lib/api/runs";
import { specQuery } from "@/lib/api/spec";
import { formatDateTime } from "@/lib/time";

import { NarrowLadder } from "./ladder-pane";
import { EMPTY_LIVE_RUN, type LiveRun } from "./live-run";
import { OutcomeBadge } from "./outcome";
import { mergeLive, runProgramLabel } from "./run-view";
import { RunsPane } from "./runs-pane";
import { StageTimeline } from "./stage-timeline";
import { useRunEvents } from "./use-run-events";
import { ReportPageLink, VerificationReport } from "./verification-report";
import { Crumbs } from "./crumbs";

const LARGER_SCREEN = "Open on a larger screen to see traces and edit the program.";

/** A plant's name; the level 1 bench is no plant (design spec §14.4). */
export function plantLabel(
  id: string,
  plants: readonly { id: string; name: string }[] | undefined,
): string {
  if (id.startsWith("composed-")) return "Composed plant · level 2";
  return id === "spec-bench" ? NO_PLANT : (plants?.find((p) => p.id === id)?.name ?? id);
}

function useNames(projectId: string) {
  const plants = useQuery(plantsQuery);
  const programs = useInfiniteQuery(programListQuery(projectId));
  const versions = programs.data?.pages.flatMap((p) => p.items) ?? [];
  return {
    plantName: (id: string) => plantLabel(id, plants.data?.items),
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

type Names = ReturnType<typeof useNames>;

/** A project in a window too narrow for the workspace: its name and run history (§13.9). */
export function NarrowProject({ project, plantName, versionOf }: { project: Project } & Names) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <h1 className="px-3 pt-3 pb-1 text-headline-md">{project.name}</h1>
      <LargerScreenNote />
      <PhoneSpec projectId={project.id} plantName={plantName} />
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
  );
}

export interface NarrowRunProps extends Names {
  project: Project;
  /** The run with its live events merged; null while it loads. */
  run: Run | null;
  live: LiveRun;
  error: Error | null;
  onRetry: () => void;
  report: Pick<UseQueryResult<RunReport>, "data" | "isError" | "error" | "refetch">;
}

/** A run in a window too narrow for the workspace: read-only, one column (§13.9). */
export function NarrowRun({ project, run, live, report, ...props }: NarrowRunProps) {
  const agent = useAgentRun(run, live, report.data);
  const spec = useQuery({ ...specQuery(project.id), enabled: !!agent });
  const terminal = run ? isTerminal(run.status) : false;
  const runLabel = run ? runProgramLabel(run, props.versionOf, "title") : "Run";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      {props.error ? (
        <div className="p-3">
          <ErrorState title="Could not load the run" error={props.error} onRetry={props.onRetry} />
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
              {props.plantName(run.plant_id)} · started {formatDateTime(run.created_at)}
              {run.finished_at ? ` · finished ${formatDateTime(run.finished_at)}` : ""}
            </p>
          </header>
          <LargerScreenNote />
          <div className="border-b border-border px-3 py-3">
            <StageTimeline run={run} vertical />
          </div>
          {agent ? (
            <div className="border-b border-border px-3 py-3">
              <AgentRounds
                run={agent.run}
                rounds={agent.rounds}
                live={terminal ? null : live}
                report={report.data}
                specLabel={specVersionLabel(spec.data?.versions ?? [], run.spec_version_id)}
                versionOf={props.versionOf}
              />
            </div>
          ) : null}
          {report.data ? (
            <VerificationReport
              report={report.data}
              timeLimitSeconds={run.time_limit_seconds}
              headline={agent?.outcome}
              action={<ReportPageLink runId={report.data.run_id} />}
            >
              <ProgramExplanation text={agent?.explanation ?? null} scripted={run.scripted} />
            </VerificationReport>
          ) : terminal && report.isError ? (
            <div className="p-3">
              <ErrorState
                title="Could not load the report"
                error={report.error}
                onRetry={() => void report.refetch()}
              />
            </div>
          ) : (
            <p className="p-3 text-body-md text-fg-muted">
              The report is written when the run finishes.
            </p>
          )}
          {run.program_id ? <NarrowLadder programId={run.program_id} /> : null}
          <p className="px-3 pt-3 pb-4">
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
  );
}

/** `/projects/[id]` opened in a narrow window or on a phone. */
export function PhoneProject({ project }: { project: Project }) {
  const names = useNames(project.id);
  return (
    <AppShell breadcrumb={<Crumbs project={project} runLabel={null} />}>
      <NarrowProject project={project} {...names} />
    </AppShell>
  );
}

/** `/projects/[id]/runs/[run]` opened in a narrow window or on a phone. */
export function PhoneRun({ project, runId }: { project: Project; runId: string }) {
  const names = useNames(project.id);
  const runQ = useQuery(runQuery(runId));
  const stored = runQ.data ?? null;
  const terminal = stored ? isTerminal(stored.status) : false;
  const events = useRunEvents(stored, { enabled: !!stored && !terminal });
  const run = stored ? mergeLive(stored, events.live) : null;
  const reportQ = useQuery({ ...reportQuery(runId), enabled: !!stored && terminal });
  const runLabel = run ? runProgramLabel(run, names.versionOf, "title") : "Run";
  return (
    <AppShell breadcrumb={<Crumbs project={project} runLabel={runLabel} />}>
      <NarrowRun
        project={project}
        run={run}
        live={events.live}
        error={runQ.error}
        onRetry={() => void runQ.refetch()}
        report={reportQ}
        {...names}
      />
    </AppShell>
  );
}
