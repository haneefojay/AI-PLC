"use client";

import type { AgentRound, Run, RunReport } from "@aiplc/ts-contracts";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  GitCompareIcon,
  LoaderCircleIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { DraftLabel } from "@/components/domain/draft-label";
import { ScriptedLabel, type Scripted } from "@/components/domain/scripted-label";
import { OutcomeBadge } from "@/components/run/outcome";
import type { AgentActivity } from "@/components/run/live-run";
import { reportHeadline, type TraceTarget } from "@/components/run/verification-report";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isTerminal } from "@/lib/api/runs";
import { cn } from "@/lib/utils";

import {
  activityWords,
  agentOutcome,
  failedChecks,
  roundState,
  type RoundTone,
} from "./agent-view";

export interface AgentRoundsProps {
  run: Run;
  rounds: readonly AgentRound[] | undefined;
  /** The live round and what the agent is doing in it; null once the run has finished. */
  live: { round: number | null; activity: AgentActivity | null } | null;
  report: RunReport | undefined;
  /** "Spec v2". */
  specLabel: string;
  versionOf: (programId: string) => number | undefined;
  /** Open a round's program; with `against`, its changes from that program. */
  onOpenProgram?: (programId: string, against: string | null) => void;
  onShowInTrace?: (target: TraceTarget) => void;
}

/** The rounds of an agent run and how it ended (design spec §14.4). */
export function AgentRounds(props: AgentRoundsProps) {
  const { run, live, report, versionOf } = props;
  const rounds = props.rounds ?? [];
  const terminal = isTerminal(run.status);
  const writing = !terminal && (live?.round ?? 1) > rounds.length;
  const outcome = terminal ? agentOutcome(run, report, rounds) : null;
  return (
    <section aria-labelledby="agent-run-title" className="flex flex-col gap-2">
      <header className="flex flex-wrap items-center gap-2">
        <h3 id="agent-run-title" className="text-title-sm">
          Agent run
        </h3>
        <span className="text-body-sm text-fg-muted">{props.specLabel}</span>
        <ScriptedLabel scripted={run.scripted} />
        <OutcomeBadge
          status={run.status}
          failureCategory={run.failure_category}
          className="ml-auto"
        />
      </header>
      <ol aria-label="Rounds" className="flex flex-col gap-2">
        {rounds.map((round, i) => (
          <Round
            key={round.round}
            {...props}
            round={round}
            previous={rounds[i - 1] ?? null}
            last={i === rounds.length - 1 && !writing}
          />
        ))}
        {writing ? (
          <li className="flex items-center gap-2 rounded-sm border border-border px-2.5 py-1.5 text-body-md">
            <Mark tone="working" />
            <span className="font-medium">Round {live?.round ?? 1}</span>
            <span className="text-fg-muted">
              {run.status === "queued" && !live?.round
                ? "Queued"
                : activityWords(live?.activity ?? null)}
            </span>
          </li>
        ) : null}
      </ol>
      {terminal && (outcome || report) ? (
        <p className="text-body-md">{outcome ?? reportHeadline(report!, run.time_limit_seconds)}</p>
      ) : null}
      {terminal && run.program_id && versionOf(run.program_id) ? (
        <div>
          <DraftLabel />
        </div>
      ) : null}
    </section>
  );
}

const MARKS: Record<RoundTone, { icon: typeof CircleCheckIcon; className: string }> = {
  passed: { icon: CircleCheckIcon, className: "text-success-text" },
  failed: { icon: OctagonXIcon, className: "text-danger-text" },
  working: {
    icon: LoaderCircleIcon,
    className: "animate-spin text-fg motion-reduce:animate-none",
  },
  unknown: { icon: CircleDashedIcon, className: "text-fg-muted" },
};

function Mark({ tone }: { tone: RoundTone }) {
  const { icon: Icon, className } = MARKS[tone];
  return <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
}

function Round({
  round,
  previous,
  last,
  run,
  live,
  versionOf,
  onOpenProgram,
  onShowInTrace,
}: AgentRoundsProps & { round: AgentRound; previous: AgentRound | null; last: boolean }) {
  const state = roundState(round, run, last);
  const version = versionOf(round.program_id);
  const program = version ? `v${version}` : "program";
  const checks = failedChecks(round);
  // The same text again is the same version: there is nothing to compare.
  const against = previous && previous.program_id !== round.program_id ? previous.program_id : null;
  return (
    <li
      aria-label={`Round ${round.round}`}
      data-tone={state.tone}
      className="flex flex-col gap-1.5 rounded-sm border border-border px-2.5 py-1.5"
    >
      <div className="flex flex-wrap items-center gap-2 text-body-md">
        <Mark tone={state.tone} />
        <span className="font-medium">
          Round {round.round} · <span className="font-mono text-code-md">{program}</span>
        </span>
        <span
          className={cn(
            state.tone === "failed" && "text-danger-text",
            state.tone === "passed" && "text-success-text",
            (state.tone === "working" || state.tone === "unknown") && "text-fg-muted",
          )}
        >
          {state.tone === "working" ? activityWords(live?.activity ?? null) : state.words}
        </span>
        {round.selected ? (
          <Badge variant="outline" className="ml-auto" title="The round this run kept">
            Kept
          </Badge>
        ) : null}
      </div>
      {round.compile && !round.compile.ok ? (
        <ul
          aria-label="Compiler diagnostics"
          className="flex flex-col gap-1 font-mono text-code-sm"
        >
          {round.compile.diagnostics.slice(0, 5).map((d, i) => {
            const error = d.severity === "error";
            const Icon = error ? OctagonXIcon : TriangleAlertIcon;
            return (
              <li key={i} className="flex gap-1.5 break-words">
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 size-3 shrink-0",
                    error ? "text-danger-text" : "text-warning-text",
                  )}
                />
                <span className="min-w-0">
                  <span className="text-fg-muted">
                    {d.line ? `Ln ${String(d.line)}` : "File"} · {String(d.severity ?? "error")}:
                  </span>{" "}
                  {String(d.message ?? "")}
                </span>
              </li>
            );
          })}
          {round.compile.diagnostics.length > 5 ? (
            <li className="text-fg-muted">and {round.compile.diagnostics.length - 5} more</li>
          ) : null}
        </ul>
      ) : null}
      {checks.length ? (
        <ul aria-label="Failing checks" className="flex flex-col gap-1.5">
          {checks.map((check) => {
            const first = check.scenarios[0]!;
            const window = first.failures[0];
            return (
              <li key={check.id} className="flex flex-col gap-0.5 text-body-sm">
                <span>
                  <span className="font-mono text-code-sm font-semibold">{check.id}</span>{" "}
                  {check.text}
                </span>
                <span className="text-fg-muted">
                  in{" "}
                  <span className="font-mono text-code-sm">
                    {check.scenarios.map((s) => s.scenario).join(", ")}
                  </span>
                  {/* Only the kept round's traces are stored. */}
                  {round.selected && window && onShowInTrace ? (
                    <>
                      {" · "}
                      <Button
                        variant="link"
                        size="xs"
                        className="h-auto p-0"
                        onClick={() =>
                          onShowInTrace({
                            scenario: first.scenario,
                            startMs: window.start_ms,
                            endMs: window.end_ms,
                          })
                        }
                      >
                        Show in trace
                        <span className="sr-only"> for {check.id}</span>
                      </Button>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {onOpenProgram ? (
        <div className="flex flex-wrap gap-2">
          {against ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => onOpenProgram(round.program_id, against)}
            >
              <GitCompareIcon aria-hidden="true" />
              Review changes
              <span className="sr-only"> of round {round.round}</span>
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={() => onOpenProgram(round.program_id, null)}>
            Open {program}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * What the model says about its program (design spec §14.4). Its words are a claim, never a result:
 * the section says so and carries the draft label.
 */
export function ProgramExplanation({
  text,
  scripted,
  className,
}: {
  text: string | null;
  /** The run's own mark: a stored text is never passed off as a model's words. */
  scripted: Scripted;
  className?: string;
}) {
  if (!text) return null;
  return (
    <section
      aria-labelledby="explanation-title"
      data-slot="program-explanation"
      className={cn("flex flex-col gap-1.5 border-t border-border pt-3", className)}
    >
      <h3 id="explanation-title" className="text-title-sm">
        The agent&apos;s explanation
      </h3>
      <p className="text-body-sm text-fg-muted">
        {scripted
          ? "Stored text of the scripted model, not written by an AI."
          : scripted === null
            ? "Written in an agent run; the model was not recorded."
            : "Written by the model."}{" "}
        The result above comes from the checks.
      </p>
      <p className="text-body-md break-words whitespace-pre-wrap">{text}</p>
      <div>
        <DraftLabel />
      </div>
    </section>
  );
}
