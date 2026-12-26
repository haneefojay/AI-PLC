"use client";

import type { ReportAssertion, ReportScenario, RunReport } from "@aiplc/ts-contracts";
import {
  CheckIcon,
  CircleCheckIcon,
  CircleIcon,
  CopyIcon,
  FileTextIcon,
  LockIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { DraftLabel } from "@/components/domain/draft-label";
import { ScriptedLabel } from "@/components/domain/scripted-label";
import { startText } from "@/components/plant/plant-model";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { formatClock, OutcomeBadge } from "./outcome";
import { judgedStatus, resultsFromReport } from "./assertion-results";
import { ResultMark } from "./result-mark";

/** What "Show in trace" opens: a scenario with the cursor at the failure window's start. */
export interface TraceTarget {
  scenario: string;
  startMs: number;
  endMs: number;
}

export interface VerificationReportProps {
  /** `GET /v1/runs/{id}/report`: the only source of every number shown. */
  report: RunReport;
  /** The run's time limit, for the timed-out headline. */
  timeLimitSeconds?: number;
  /** How an agent run ended, in place of the usual headline (design spec §14.4). */
  headline?: string | null;
  /** At the right of the title, not printed. */
  action?: ReactNode;
  /** Below the verdict, above the scenarios: the agent's explanation. */
  children?: ReactNode;
  /** Shown as a link per failure window when the trace can be opened here. */
  onShowInTrace?: (target: TraceTarget) => void;
  className?: string;
}

const LEVEL_WORDS: Record<string, string> = {
  reference_plant: "reference plant, level 3",
  composed_plant: "confirmed composed plant, level 2",
  specification: "scripted inputs, level 1",
  benchmark_task: "benchmark task, simulated plant",
};

export function levelWords(level: string): string {
  return LEVEL_WORDS[level] ?? level.replace(/_/g, " ");
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** " A6 was never triggered, so it was not exercised.": said beside a pass, never hidden. */
function notTriggeredWords(report: RunReport): string {
  const ids = [...resultsFromReport(report)]
    .filter(([, r]) => !r.passedIn.length && !r.failedIn.length)
    .map(([id]) => id);
  if (!ids.length) return "";
  return ids.length === 1
    ? ` ${ids[0]} was never triggered, so it was not exercised.`
    : ` ${ids.join(", ")} were never triggered, so they were not exercised.`;
}

/** The headline under the badge (design spec §13.7). */
export function reportHeadline(report: RunReport, timeLimitSeconds?: number): string {
  const { summary, plant } = report;
  switch (report.status) {
    case "passed":
      return `Every assertion and safety rule passed in all ${plural(summary.scenarios_total, "scenario")} against ${plant.name} (${levelWords(report.verification_level)}).${notTriggeredWords(report)}`;
    case "failed": {
      if (report.failure_category === "compile_error") {
        return "The program did not compile. No scenario was run.";
      }
      const failedScenarios = report.scenarios.filter((s) => s.outcome === "failed").length;
      // Distinct rules: the report's own count is per scenario (one rule failing in two is two).
      const failedRules = new Set(
        report.scenarios.flatMap((s) =>
          s.assertions.filter((a) => a.status === "failed").map((a) => a.id),
        ),
      ).size;
      return `${plural(failedRules, "assertion")} failed in ${failedScenarios} of ${plural(summary.scenarios_total, "scenario")}.`;
    }
    case "cancelled":
      return "Stopped before it finished. Nothing is concluded about the program.";
    case "timed_out":
      return timeLimitSeconds
        ? `Reached its ${formatClock(timeLimitSeconds)} limit. Nothing is concluded about the program.`
        : "Reached its time limit. Nothing is concluded about the program.";
    case "error":
      return "Zoralogic could not finish this verification. Nothing is concluded about the program.";
    default:
      return "The report is written when the run finishes.";
  }
}

/**
 * A run's stored report as plain, semantic text (design spec §13.7): outcome, draft label,
 * summary, every scenario with its assertions and failure windows, safety rules last, provenance.
 * Takes a report and callbacks, not a route, so `/reports/[run]` (F7) reuses it unchanged.
 */
export function VerificationReport({
  report,
  timeLimitSeconds,
  headline,
  action,
  children,
  onShowInTrace,
  className,
}: VerificationReportProps) {
  const { summary } = report;
  const diagnostics = report.compile.diagnostics as {
    line?: number | null;
    column?: number | null;
    severity?: string;
    message?: string;
  }[];
  const compileFailed = report.failure_category === "compile_error";
  return (
    <article
      aria-labelledby="report-title"
      data-slot="verification-report"
      data-status={report.status}
      className={cn("flex max-w-4xl flex-col gap-4 p-4 text-body-md", className)}
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="report-title" className="text-headline-md">
            Verification report
          </h2>
          <OutcomeBadge status={report.status} failureCategory={report.failure_category} />
          {action ? <div className="ml-auto print:hidden">{action}</div> : null}
        </div>
        <p className="text-body-md text-fg">
          {headline ?? reportHeadline(report, timeLimitSeconds)}
        </p>
        {report.error?.message && report.status !== "passed" && !headline ? (
          <p className="text-body-md text-fg">{report.error.message}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <DraftLabel />
          <ScriptedNote report={report} />
        </div>
        <p className="text-body-sm text-fg-muted">
          {report.program
            ? `Program v${report.program.version} against`
            : "No program was generated."}{" "}
          {report.plant.name} · {levelWords(report.verification_level)} ·{" "}
          {plural(summary.scenarios_passed, "scenario")} passed
          {summary.scenarios_not_run ? `, ${summary.scenarios_not_run} not run` : ""} of{" "}
          {summary.scenarios_total} · {plural(summary.assertions_checked, "check")} ·{" "}
          {plural(summary.assertions_failed, "failed result")}
        </p>
        {report.verification_limit && <p className="text-body-sm">{report.verification_limit}</p>}
      </header>

      {children}

      {compileFailed ? (
        <section aria-labelledby="report-compile" className="flex flex-col gap-1">
          <h3 id="report-compile" className="text-title-sm">
            Compiler diagnostics
          </h3>
          {diagnostics.length ? (
            <ul className="flex flex-col gap-1 font-mono text-code-md">
              {diagnostics.map((d, i) => (
                <li key={i} className="flex gap-2">
                  {d.severity === "error" ? (
                    <OctagonXIcon
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-danger-text"
                    />
                  ) : (
                    <TriangleAlertIcon
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-warning-text"
                    />
                  )}
                  <span>
                    <span className="text-fg-muted">
                      {d.line ? `Ln ${d.line}${d.column ? `, Col ${d.column}` : ""}` : "File"} ·{" "}
                      {d.severity ?? "error"}:
                    </span>{" "}
                    {d.message}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-fg-muted">The compiler reported no details.</p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="report-scenarios" className="flex flex-col gap-3">
        <h3 id="report-scenarios" className="text-title-sm">
          Scenarios
        </h3>
        <ol className="flex flex-col gap-3">
          {report.scenarios.map((scenario) => (
            <ScenarioSection key={scenario.id} scenario={scenario} onShowInTrace={onShowInTrace} />
          ))}
        </ol>
      </section>

      <Provenance report={report} />
    </article>
  );
}

/** From a run to its report page, to read, link to or print (design spec §16.2). */
export function ReportPageLink({ runId }: { runId: string }) {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link href={`/reports/${runId}`}>
        <FileTextIcon aria-hidden="true" />
        Open report page
      </Link>
    </Button>
  );
}

/** Who really answered, when it was not a model or is not known (design spec §16.1). */
function ScriptedNote({ report }: { report: RunReport }) {
  const { program } = report;
  const [scripted, words] =
    report.scripted === true
      ? [true, "The agent's answers in this run were stored programs, not the work of an AI model."]
      : report.scripted === null
        ? [null, "This run is from before Zoralogic recorded the model."]
        : program?.scripted === true
          ? [
              true,
              `Program v${program.version} was written by the scripted model, not by an AI model.`,
            ]
          : program?.scripted === null
            ? [null, `Program v${program.version} is from before Zoralogic recorded the model.`]
            : [false, ""];
  if (scripted === false) return null;
  return (
    <>
      <ScriptedLabel scripted={scripted} />
      <span className="text-body-sm">{words}</span>
    </>
  );
}

const SCENARIO_WORDS: Record<ReportScenario["outcome"], string> = {
  passed: "Passed",
  failed: "Failed",
  not_run: "Not run",
};

function ScenarioSection({
  scenario,
  onShowInTrace,
}: {
  scenario: ReportScenario;
  onShowInTrace?: (target: TraceTarget) => void;
}) {
  // Plant assertions first, the fixed safety rules last (runs.md §6 keeps this order).
  const plantRules = scenario.assertions.filter((a) => !a.fixed);
  const safetyRules = scenario.assertions.filter((a) => a.fixed);
  const start = startText(scenario);
  return (
    <li className="rounded-sm border border-border bg-panel" data-outcome={scenario.outcome}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h4 className="font-mono text-code-md text-fg">{scenario.id}</h4>
        <ScenarioOutcome outcome={scenario.outcome} />
        <span className="text-body-sm text-fg-muted">
          {formatClock(scenario.duration_ms / 1000)}
        </span>
      </div>
      <div className="flex flex-col gap-2 px-3 py-2">
        <p className="text-body-sm text-fg-muted">
          {scenario.description}
          {start ? (
            <span className="block">
              Starts with <span className="font-mono">{start}</span>
            </span>
          ) : null}
        </p>
        {scenario.faults.length ? (
          <p className="flex flex-wrap items-center gap-1.5 text-body-sm">
            <span className="text-fg-muted">
              {scenario.outcome === "not_run" ? "Faults not injected:" : "Faults injected:"}
            </span>
            {scenario.faults.map((fault) => (
              <span key={fault} className="inline-flex items-center gap-1 font-mono text-code-sm">
                <TriangleAlertIcon aria-hidden="true" className="size-3 text-warning-text" />
                {fault}
              </span>
            ))}
          </p>
        ) : null}
        {scenario.outcome === "not_run" ? (
          <p className="text-body-sm text-fg-muted">This scenario was not run.</p>
        ) : (
          <ul className="flex flex-col gap-1.5" aria-label={`Assertions in ${scenario.id}`}>
            {[...plantRules, ...safetyRules].map((assertion) => (
              <AssertionRow
                key={assertion.id}
                scenario={scenario.id}
                assertion={assertion}
                onShowInTrace={onShowInTrace}
              />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function ScenarioOutcome({ outcome }: { outcome: ReportScenario["outcome"] }) {
  const Icon =
    outcome === "passed" ? CircleCheckIcon : outcome === "failed" ? OctagonXIcon : CircleIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-label-md",
        outcome === "passed" && "text-success-text",
        outcome === "failed" && "text-danger-text",
        outcome === "not_run" && "text-fg-muted",
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {SCENARIO_WORDS[outcome]}
    </span>
  );
}

const RESULT_WORDS = { passed: "Passed", failed: "Failed", not_triggered: "Not triggered" };

function AssertionRow({
  scenario,
  assertion,
  onShowInTrace,
}: {
  scenario: string;
  assertion: ReportAssertion;
  onShowInTrace?: (target: TraceTarget) => void;
}) {
  const status = judgedStatus(assertion);
  return (
    <li className="flex flex-col gap-1" data-status={status}>
      <div className="flex flex-wrap items-start gap-x-2 sm:flex-nowrap">
        <ResultMark
          status={status}
          words={RESULT_WORDS[status]}
          className="text-label-md sm:w-28"
        />
        <span className="shrink-0 font-mono text-code-md text-fg">{assertion.id}</span>
        <span className="min-w-0 flex-1 max-sm:order-last max-sm:basis-full">
          {assertion.fixed ? (
            <span className="mr-1 inline-flex items-center gap-1 text-label-sm text-fg-muted">
              <LockIcon aria-hidden="true" className="size-3" />
              Safety rule: fixed ·
            </span>
          ) : null}
          {assertion.text}
        </span>
        <span className="ml-auto shrink-0 text-body-sm text-fg-muted tabular-nums">
          {plural(assertion.checks, "check")}
        </span>
      </div>
      {assertion.failures.length ? (
        <ul className="ml-4 sm:ml-[7.5rem] flex flex-col gap-1">
          {assertion.failures.map((failure, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 text-body-sm">
              <span className="font-mono text-code-sm tabular-nums">
                {(failure.start_ms / 1000).toFixed(2)} s to {(failure.end_ms / 1000).toFixed(2)} s
              </span>
              <span className="text-fg">{failure.message}</span>
              {onShowInTrace ? (
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto p-0"
                  onClick={() =>
                    onShowInTrace({ scenario, startMs: failure.start_ms, endMs: failure.end_ms })
                  }
                >
                  Show in trace
                  <span className="sr-only">
                    {" "}
                    for {assertion.id} in {scenario}
                  </span>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// --- provenance -------------------------------------------------------------------------------

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function Provenance({ report }: { report: RunReport }) {
  const p = report.provenance as Record<string, Json>;
  const compiler = p.compiler as { name?: string; version?: string } | undefined;
  const runtime = p.runtime as { version?: string; image?: string } | undefined;
  const timing = p.timing as Record<string, number> | undefined;
  const rows: [string, string | null, boolean][] = [
    ["Program", report.program ? `v${report.program.version}` : "No program was generated.", false],
    ["Program hash", report.program?.sha256 ?? null, true],
    ["Plant", report.plant.name, false],
    ["Plant version", report.plant.version, true],
    ["Seed", p.seed !== undefined ? String(p.seed) : null, false],
    ["Compiler", compiler ? `${compiler.name} ${compiler.version}` : null, false],
    ["Runtime", runtime?.version ? `OpenPLC ${runtime.version}` : null, false],
    ["Runtime image", runtime?.image ?? null, true],
    ["Simulator", typeof p.simulator_version === "string" ? p.simulator_version : null, false],
    ["Sandbox image", typeof p.sandbox_image === "string" ? p.sandbox_image : null, true],
    ["Worker", typeof p.worker_version === "string" ? p.worker_version : null, false],
    [
      "Timing",
      timing
        ? Object.entries(timing)
            .map(([k, v]) => `${k.replace(/_ms$/, "")} ${v} ms`)
            .join(" · ")
        : null,
      false,
    ],
    ["Created", formatDateTime(report.created_at), false],
    ["Started", report.started_at ? formatDateTime(report.started_at) : null, false],
    ["Finished", report.finished_at ? formatDateTime(report.finished_at) : null, false],
  ];
  return (
    <section aria-labelledby="report-provenance" className="flex flex-col gap-2">
      <h3 id="report-provenance" className="text-title-sm">
        Provenance
      </h3>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-body-sm">
        {rows.map(([name, value, hash]) =>
          value === null ? null : <Row key={name} name={name} value={value} hash={hash} />,
        )}
        {report.scenarios.map((s) =>
          s.trace_sha256 ? (
            <Row key={s.id} name={`Trace ${s.id}`} value={s.trace_sha256} hash />
          ) : null,
        )}
      </dl>
    </section>
  );
}

function Row({ name, value, hash }: { name: string; value: string; hash: boolean }) {
  return (
    <>
      <dt className="text-fg-muted">{name}</dt>
      <dd className="flex min-w-0 items-center gap-1">
        <span className={cn("min-w-0 break-all", hash && "font-mono text-code-sm")}>{value}</span>
        {hash ? <CopyButton value={value} name={name} /> : null}
      </dd>
    </>
  );
}

function CopyButton({ value, name }: { value: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="print:hidden"
      aria-label={copied ? `${name} copied` : `Copy ${name.toLowerCase()}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
    </Button>
  );
}
