"use client";

import type { PlantDetail, Project, Run, RunReport } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import { FileQuestionIcon, MonitorIcon, PrinterIcon } from "lucide-react";
import Link from "next/link";
import { use, useMemo, useState, type ReactNode } from "react";

import { ProgramExplanation } from "@/components/agent/agent-rounds";
import { useAgentRun } from "@/components/agent/use-agent-run";
import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { ExportMenu } from "@/components/export/export-menu";
import { CursorStore } from "@/components/run/cursor-store";
import { LadderPane, NarrowLadder, type PowerFlow } from "@/components/run/ladder-pane";
import { LadderSelectionStore } from "@/components/run/ladder-selection";
import { EMPTY_LIVE_RUN } from "@/components/run/live-run";
import { PlantChangedNote } from "@/components/run/plant-changed-note";
import { defaultScenario, mergeLive, statusWords } from "@/components/run/run-view";
import { TracePanel } from "@/components/run/trace-panel";
import { useRunEvents } from "@/components/run/use-run-events";
import { VerificationReport, type TraceTarget } from "@/components/run/verification-report";
import { AppShell } from "@/components/shell/app-shell";
import { WORKSPACE_WIDE_ENOUGH_QUERY } from "@/components/shell/use-workspace-layout";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { isNotFound } from "@/lib/api/errors";
import { programLadderQuery } from "@/lib/api/ladder";
import { plantQuery } from "@/lib/api/plants";
import { projectQuery } from "@/lib/api/projects";
import { isTerminal, programQuery, reportQuery, runQuery } from "@/lib/api/runs";
import { benchQuery } from "@/lib/api/spec";
import { formatDateTime } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";

import { ReportPrint } from "./report-print";
import { StListing, stLineId } from "./st-listing";

const TRACE_ID = "plant-and-trace";
const LADDER_ID = "ladder";
const ST_ID = "structured-text";

/** `/reports/[run]` (design spec §16.2): one finished run to read, link to and print. */
export function ReportRoute({ params }: { params: Promise<{ run: string }> }) {
  const { run } = use(params);
  return <ReportPage runId={run} />;
}

export function ReportPage({ runId }: { runId: string }) {
  const runQ = useQuery(runQuery(runId));
  const stored = runQ.data ?? null;
  const terminal = stored ? isTerminal(stored.status) : false;
  // Until the run ends the page follows it; its end reads the run and the report again.
  const events = useRunEvents(stored, { enabled: !!stored && !terminal });
  const run = stored ? mergeLive(stored, events.live) : null;
  const projectQ = useQuery({ ...projectQuery(run?.project_id ?? ""), enabled: !!run });
  const reportQ = useQuery({ ...reportQuery(runId), enabled: terminal });
  const project = projectQ.data ?? null;

  // The same page whether the run is missing or another organisation's: nothing tells them apart.
  if ((runQ.isError && !run && isNotFound(runQ.error)) || events.connection === "not_found") {
    return (
      <Shell project={null}>
        <EmptyState
          icon={FileQuestionIcon}
          title="Report not found"
          titleAs="h1"
          description="It does not exist, or it belongs to an organisation you are not working in. If it is in another of your organisations, switch to it first."
          action={
            <Button variant="outline" asChild>
              <Link href="/projects">Back to projects</Link>
            </Button>
          }
        />
      </Shell>
    );
  }
  const failed = runQ.isError && !run ? runQ : projectQ.isError && !project ? projectQ : null;
  if (failed) {
    return (
      <Shell project={null}>
        <div className="p-4">
          <ErrorState
            title="Could not load the report"
            error={failed.error}
            onRetry={() => void failed.refetch()}
            retrying={failed.isFetching}
          />
        </div>
      </Shell>
    );
  }
  if (!run || !project) {
    return (
      <Shell project={null}>
        <ReportSkeleton />
      </Shell>
    );
  }
  if (!terminal) {
    return (
      <Shell project={project}>
        <div className="flex max-w-4xl flex-col items-start gap-2 p-4">
          <h1 className="text-headline-lg">{project.name}</h1>
          <p className="text-body-md">
            This run has not finished yet. The report is written when it ends, and appears here.
          </p>
          <p role="status" className="text-body-md text-fg-muted">
            {statusWords(run)}
          </p>
          <Button variant="outline" asChild>
            <Link href={`/projects/${project.id}/runs/${run.id}`}>Open the run</Link>
          </Button>
        </div>
      </Shell>
    );
  }
  if (!reportQ.data) {
    return (
      <Shell project={project}>
        {reportQ.isError ? (
          <div className="p-4">
            <ErrorState
              title="Could not load the report"
              error={reportQ.error}
              onRetry={() => void reportQ.refetch()}
              retrying={reportQ.isFetching}
            />
          </div>
        ) : (
          <ReportSkeleton />
        )}
      </Shell>
    );
  }
  return (
    <Shell project={project}>
      <Report key={run.id} project={project} run={run} report={reportQ.data} />
    </Shell>
  );
}

function Shell({ project, children }: { project: Project | null; children: ReactNode }) {
  return (
    <AppShell
      breadcrumb={
        <>
          {project ? (
            <>
              <Link
                href={`/projects/${project.id}`}
                className="min-w-0 truncate text-fg-muted underline-offset-2 hover:underline"
              >
                {project.name}
              </Link>
              <span aria-hidden="true" className="text-fg-muted">
                /
              </span>
            </>
          ) : null}
          <span aria-current="page" className="text-fg">
            Report
          </span>
        </>
      }
    >
      <div className="min-h-0 flex-1 overflow-auto" data-slot="report-scroll">
        {children}
      </div>
    </AppShell>
  );
}

function ReportSkeleton() {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading the report">
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-48 w-full max-w-4xl" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

function Report({ project, run, report }: { project: Project; run: Run; report: RunReport }) {
  const wide = useMediaQuery(WORKSPACE_WIDE_ENOUGH_QUERY);
  const agent = useAgentRun(run, EMPTY_LIVE_RUN, report);
  const programQ = useQuery({
    ...programQuery(run.program_id ?? ""),
    enabled: !!run.program_id,
  });
  const program = programQ.data;
  const isLadder = program?.source_kind === "ladder";
  const ladderQ = useQuery({ ...programLadderQuery(run.program_id ?? ""), enabled: isLadder });

  const ran = report.scenarios.filter((s) => s.outcome !== "not_run").map((s) => s.id);
  const [shown, setShown] = useState<{ scenario: string | null; ms?: number; nonce: number }>(
    () => {
      const scenario = defaultScenario(ran, EMPTY_LIVE_RUN, report);
      const first = report.scenarios
        .find((s) => s.id === scenario)
        ?.assertions.flatMap((a) => a.failures)
        .sort((a, b) => a.start_ms - b.start_ms)[0];
      return { scenario, ms: first?.start_ms, nonce: 0 };
    },
  );
  const cursor = useMemo(() => new CursorStore(), []);
  const selection = useMemo(() => new LadderSelectionStore(), []);

  const goTo = (id: string) => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  };
  const showInTrace = (target: TraceTarget) => {
    setShown((s) => ({ scenario: target.scenario, ms: target.startMs, nonce: s.nonce + 1 }));
    goTo(TRACE_ID);
  };

  const headline = agent?.outcome ?? null;
  const explanation = agent?.explanation ? (
    <ProgramExplanation text={agent.explanation} scripted={report.scripted} />
  ) : null;
  const flow: PowerFlow = shown.scenario
    ? {
        kind: "run",
        label: `This run · ${shown.scenario}`,
        stored: { runId: run.id, scenario: shown.scenario },
        live: null,
      }
    : { kind: "none", message: "No scenario was run, so there is no power flow." };

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2 border-b border-border bg-panel px-4 py-3">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-headline-lg break-words">
              {project.name}
              {report.program ? ` · Program v${report.program.version}` : ""}
            </h1>
            <p className="text-body-sm text-fg-muted">
              {report.plant.name} · {formatDateTime(report.finished_at ?? report.created_at)}
            </p>
            {report.program ? (
              <p className="text-body-sm text-fg-muted">
                sha256{" "}
                <span className="font-mono text-code-sm break-all">{report.program.sha256}</span>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/projects/${project.id}/runs/${run.id}`}>Open in the workspace</Link>
            </Button>
            {report.program && run.program_id ? (
              <ExportMenu
                programId={run.program_id}
                version={report.program.version}
                runId={run.id}
              />
            ) : null}
            <Button size="sm" onClick={() => window.print()}>
              <PrinterIcon aria-hidden="true" />
              Print
            </Button>
          </div>
        </div>
        <nav aria-label="Sections of the report" className="flex flex-wrap gap-x-4 gap-y-1">
          {(
            [
              ["report-scenarios", "Assertions"],
              [TRACE_ID, "Plant and trace"],
              isLadder ? [LADDER_ID, "Ladder"] : null,
              run.program_id ? [ST_ID, "Structured Text"] : null,
            ] as const
          ).map((entry) =>
            entry ? (
              <a
                key={entry[0]}
                href={`#${entry[0]}`}
                className="text-body-sm text-primary underline-offset-2 hover:underline"
              >
                {entry[1]}
              </a>
            ) : null,
          )}
        </nav>
      </header>

      <VerificationReport
        report={report}
        timeLimitSeconds={run.time_limit_seconds}
        headline={headline}
        onShowInTrace={wide ? showInTrace : undefined}
      >
        {explanation}
      </VerificationReport>

      <Section id={TRACE_ID} title="Plant and trace">
        {!shown.scenario ? (
          <p className="px-4 py-3 text-body-md text-fg-muted">
            {run.program_id
              ? "No scenario was run, so there is no trace."
              : "No program was generated, so there is no trace."}
          </p>
        ) : wide ? (
          <TraceSection
            key={`${shown.scenario}:${shown.nonce}`}
            run={run}
            report={report}
            scenario={shown.scenario}
            ms={shown.ms}
            scenarios={ran}
            onScenario={(scenario) => setShown((s) => ({ scenario, nonce: s.nonce + 1 }))}
            cursor={cursor}
          />
        ) : (
          <p className="flex items-center gap-2 px-4 py-3 text-body-md text-fg-muted">
            <MonitorIcon aria-hidden="true" className="size-3.5 shrink-0" />
            Open on a larger screen to see the plant and the trace.
          </p>
        )}
      </Section>

      {program && isLadder ? (
        <Section id={LADDER_ID} title={`Ladder of v${program.version}`} bare={!wide}>
          {wide ? (
            <div className="flex h-[70vh] min-h-105 flex-col">
              <LadderPane
                projectId={project.id}
                projectName={project.name}
                program={program}
                flow={flow}
                cursor={cursor}
                selection={selection}
                onShowInSt={(line) => {
                  document.getElementById(stLineId(line))?.scrollIntoView({ block: "center" });
                }}
                outcome={{ status: report.status, failureCategory: report.failure_category }}
              />
            </div>
          ) : (
            <NarrowLadder programId={program.id} />
          )}
        </Section>
      ) : null}

      <Section
        id={ST_ID}
        title={program ? `Structured Text of v${program.version}` : "Structured Text"}
      >
        {program ? (
          <StListing
            ids
            source={program.source}
            label={`Structured Text of v${program.version}`}
            className="bg-panel py-3 pr-4"
          />
        ) : !run.program_id ? (
          <p className="px-4 py-3 text-body-md text-fg-muted">No program was generated.</p>
        ) : programQ.isError ? (
          <div className="p-4">
            <ErrorState
              title="Could not load the program"
              error={programQ.error}
              onRetry={() => void programQ.refetch()}
              retrying={programQ.isFetching}
            />
          </div>
        ) : (
          <div className="p-4" aria-busy="true" aria-label="Loading the program">
            <Skeleton className="h-40 w-full" />
          </div>
        )}
      </Section>

      <ReportPrint
        project={project.name}
        report={report}
        timeLimitSeconds={run.time_limit_seconds}
        headline={headline}
        explanation={explanation}
        program={run.program_id ? program : null}
        ladder={isLadder ? ladderQ.data?.ladder : program ? null : undefined}
      />
    </div>
  );
}

function Section({
  id,
  title,
  bare = false,
  children,
}: {
  id: string;
  title: string;
  /** The content brings its own heading. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-label={title}
      className="border-t border-border outline-none"
    >
      {bare ? null : <h2 className="px-4 pt-4 pb-2 text-headline-md">{title}</h2>}
      {children}
    </section>
  );
}

function TraceSection({
  run,
  report,
  scenario,
  ms,
  scenarios,
  onScenario,
  cursor,
}: {
  run: Run;
  report: RunReport;
  scenario: string;
  ms: number | undefined;
  scenarios: readonly string[];
  onScenario: (scenario: string) => void;
  cursor: CursorStore;
}) {
  const composed = run.verification_level === "composed_plant";
  const bench = composed || run.verification_level === "specification";
  const plantQ = useQuery({ ...plantQuery(run.plant_id), enabled: !bench });
  const benchQ = useQuery({
    ...benchQuery(run.project_id, run.spec_version_id ?? "", composed ? run.plant_id : undefined),
    enabled: bench && !!run.spec_version_id,
  });
  const query = bench ? benchQ : plantQ;
  const plant: PlantDetail | undefined = query.data;
  return (
    <>
      <div className="flex items-center gap-2 px-4 pb-2">
        <span className="text-body-sm text-fg-muted">Scenario</span>
        <Select value={scenario} onValueChange={onScenario}>
          <SelectTrigger size="sm" aria-label="Scenario" className="font-mono text-code-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {scenarios.map((id) => (
              <SelectItem key={id} value={id} className="font-mono text-code-sm">
                {id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col border-t border-border bg-panel">
        {plant ? (
          <>
            <PlantChangedNote ran={report.plant.version} now={plant.version} />
            <div className="h-130 [--plant:460px]">
              <TracePanel
                plant={plant}
                source={{ kind: "stored", runId: run.id, scenario }}
                initialMs={ms}
                cursor={cursor}
              />
            </div>
          </>
        ) : query.isError ? (
          isNotFound(query.error) ? (
            <p className="px-4 py-3 text-body-md text-fg-muted">
              This plant can no longer be drawn. The report and its results stay.
            </p>
          ) : (
            <div className="p-4">
              <ErrorState
                title="Could not load the plant"
                error={query.error}
                onRetry={() => void query.refetch()}
                retrying={query.isFetching}
              />
            </div>
          )
        ) : (
          <div className="p-4" aria-busy="true" aria-label="Loading the plant">
            <Skeleton className="h-80 w-full" />
          </div>
        )}
      </div>
    </>
  );
}
