import type { Run } from "@aiplc/ts-contracts";
import { CheckIcon, CircleIcon, LoaderCircleIcon, MinusIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { OutcomeBadge } from "./outcome";
import { isTerminal } from "@/lib/api/runs";

/** What the timeline needs of a run (also satisfied by a run merged with live events). */
export type TimelineRun = Pick<
  Run,
  | "status"
  | "failure_category"
  | "queue_position"
  | "scenarios_done"
  | "scenarios_total"
  | "started_at"
>;

export type StepState = "done" | "current" | "pending" | "skipped";

export interface TimelineStep {
  id: "queued" | "compiling" | "simulating" | "evaluating";
  name: string;
  state: StepState;
  /** "position 2", "scenario 2 of 3", "not reached". */
  detail: string | null;
}

const ORDER = ["queued", "compiling", "simulating", "evaluating"] as const;
const NAMES = {
  queued: "Queued",
  compiling: "Compiling",
  simulating: "Simulating",
  evaluating: "Evaluating",
} as const;

/** The four steps before the outcome (design spec §13.2), from a run's stored or live state. */
export function timelineSteps(run: TimelineRun): TimelineStep[] {
  const { status } = run;
  if (!isTerminal(status)) {
    const at = ORDER.indexOf(status as (typeof ORDER)[number]);
    return ORDER.map((id, i) => ({
      id,
      name: NAMES[id],
      state: i < at ? "done" : i === at ? "current" : "pending",
      detail: i === at ? currentDetail(run, id) : null,
    }));
  }
  // Finished: which steps were reached.
  const reached = new Set<string>(["queued"]);
  if (status === "passed" || (status === "failed" && run.failure_category !== "compile_error")) {
    ORDER.forEach((id) => reached.add(id));
  } else {
    if (run.started_at) reached.add("compiling");
    if (run.scenarios_done > 0) reached.add("simulating");
    if (run.scenarios_total > 0 && run.scenarios_done === run.scenarios_total) {
      reached.add("evaluating");
    }
  }
  return ORDER.map((id) => {
    const done = reached.has(id);
    return {
      id,
      name: NAMES[id],
      state: done ? "done" : "skipped",
      detail: done ? null : "not reached",
    };
  });
}

function currentDetail(run: TimelineRun, id: TimelineStep["id"]): string | null {
  if (id === "queued") return run.queue_position ? `position ${run.queue_position}` : null;
  if (id === "simulating" && run.scenarios_total > 0) {
    const n = Math.min(run.scenarios_done + 1, run.scenarios_total);
    return `scenario ${n} of ${run.scenarios_total}`;
  }
  return null;
}

/**
 * `Queued › Compiling › Simulating › Evaluating › Result` (design spec §13.2). Every step has a
 * mark of its own shape and its name in text; the current one adds its detail.
 */
export function StageTimeline({
  run,
  className,
  vertical = false,
}: {
  run: TimelineRun | null;
  className?: string;
  /** One step per line (the phone run view, design spec §13.9). */
  vertical?: boolean;
}) {
  if (!run) {
    return (
      <p className={cn("text-body-sm text-fg-muted", className)} data-slot="stage-timeline">
        No run yet
      </p>
    );
  }
  const steps = timelineSteps(run);
  const finished = isTerminal(run.status);
  return (
    <ol
      aria-label="Run stages"
      data-slot="stage-timeline"
      className={cn(
        "relative flex min-w-0 gap-1 text-body-sm",
        vertical ? "flex-col items-start gap-1.5" : "items-center",
        className,
      )}
    >
      {steps.map((step) => (
        <li
          key={step.id}
          className={cn(
            "flex shrink-0 items-center gap-1",
            // A narrow run bar shows the current step only (design spec §14.1).
            !vertical && step.state !== "current" && "@max-[1240px]/runbar:sr-only",
          )}
          aria-current={step.state === "current" ? "step" : undefined}
          data-state={step.state}
        >
          <StepMark state={step.state} />
          <span
            className={cn(
              step.state === "pending" || step.state === "skipped" ? "text-fg-muted" : "text-fg",
            )}
          >
            {step.name}
            {step.detail ? <span className="text-fg-muted"> · {step.detail}</span> : null}
            {step.state === "done" ? <span className="sr-only"> (done)</span> : null}
          </span>
          {vertical ? null : (
            <span aria-hidden="true" className="px-0.5 text-fg-muted">
              ›
            </span>
          )}
        </li>
      ))}
      {/* In a narrow run bar the steps scroll under the outcome, which stays in view. */}
      <li
        className={cn(
          "flex shrink-0 items-center",
          finished && !vertical && "sticky right-0 bg-panel pl-1",
        )}
        data-state={finished ? "done" : "pending"}
      >
        {finished ? (
          <OutcomeBadge status={run.status} failureCategory={run.failure_category} />
        ) : (
          <span className="flex items-center gap-1 text-fg-muted">
            <CircleIcon aria-hidden="true" className="size-3.5" />
            Result
          </span>
        )}
      </li>
    </ol>
  );
}

function StepMark({ state }: { state: StepState }) {
  const base = "size-3.5 shrink-0";
  switch (state) {
    case "done":
      return <CheckIcon aria-hidden="true" className={cn(base, "text-fg")} />;
    case "current":
      return (
        <span
          aria-hidden="true"
          className="flex size-4 shrink-0 items-center justify-center rounded-full ring-2 ring-primary"
        >
          <LoaderCircleIcon className="size-3 animate-spin text-primary motion-reduce:animate-none" />
        </span>
      );
    case "skipped":
      return <MinusIcon aria-hidden="true" className={cn(base, "text-fg-muted")} />;
    default:
      return <CircleIcon aria-hidden="true" className={cn(base, "text-fg-muted")} />;
  }
}
