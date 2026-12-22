"use client";

import type { PlantSummary, Run } from "@aiplc/ts-contracts";
import { LoaderCircleIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isTerminal } from "@/lib/api/runs";
import { cn } from "@/lib/utils";

import { formatClock } from "./outcome";
import { StageTimeline, type TimelineRun } from "./stage-timeline";

/** The main action at the right end of the run bar (design spec §13.2). */
export type RunAction =
  | {
      kind: "run";
      /** Why Run cannot be pressed, shown beside it as text; null when it can. */
      disabledReason: string | null;
      tooltip: string;
      onRun: () => void;
      /** "Run" by default; "Run your draft" on the run route. */
      label?: string;
    }
  | { kind: "starting" }
  | { kind: "stop"; onStop: () => void }
  | { kind: "stopping" }
  | { kind: "none" };

export type RunBarRun = TimelineRun &
  Pick<Run, "created_at" | "time_limit_seconds" | "finished_at">;

export interface RunBarProps {
  /** The reference plants; null while they load. */
  plants: readonly PlantSummary[] | null;
  plantId: string | null;
  onPlantChange?: (plantId: string) => void;
  /** No plant change while a run is active, or on the run route. */
  plantLocked: boolean;
  run: RunBarRun | null;
  action: RunAction;
  /** At the start: opens the Program pane while it is collapsed. */
  start?: ReactNode;
  /** Before the main action: opens the Runs pane while it is collapsed. */
  beforeAction?: ReactNode;
}

/** Plant · stages · elapsed · Run or Stop run (design spec §13.2), 44 px. */
export function RunBar({
  plants,
  plantId,
  onPlantChange,
  plantLocked,
  run,
  action,
  start,
  beforeAction,
}: RunBarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Run"
      aria-orientation="horizontal"
      data-slot="run-bar"
      className="flex h-11 shrink-0 items-center gap-3 border-b border-border bg-panel px-3"
    >
      {start}
      <div className="flex shrink-0 items-center gap-2">
        <label htmlFor="run-plant" className="text-label-md text-fg-muted">
          Plant
        </label>
        <Select
          value={plantId ?? ""}
          onValueChange={(value) => onPlantChange?.(value)}
          disabled={plantLocked || !plants || !onPlantChange}
        >
          <SelectTrigger id="run-plant" size="sm" className="w-52">
            <SelectValue
              placeholder={
                !plants
                  ? "Loading plants…"
                  : run && !onPlantChange
                    ? "No plant view"
                    : "Choose a plant"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {(plants ?? []).map((plant) => (
              <SelectItem key={plant.id} value={plant.id}>
                {plant.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto">
        <StageTimeline run={run} />
      </div>
      {run ? <Elapsed run={run} /> : null}
      {beforeAction}
      <MainAction action={action} />
    </div>
  );
}

function subscribeSecond(onChange: () => void): () => void {
  const timer = setInterval(onChange, 1000);
  return () => clearInterval(timer);
}

const subscribeNever = () => () => {};

/** The time in whole seconds, ticking only while `active`. */
function useNowSecond(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribeSecond : subscribeNever,
    () => Math.floor(Date.now() / 1000) * 1000,
    () => 0,
  );
}

/** `01:12 / 03:40`: since `started_at` (since `created_at` while queued) against the limit. */
function Elapsed({ run }: { run: RunBarRun }) {
  const active = !isTerminal(run.status);
  const now = useNowSecond(active);
  const from = Date.parse(run.started_at ?? run.created_at);
  const to = active || !run.finished_at ? now : Date.parse(run.finished_at);
  const seconds = Math.max(0, (to - from) / 1000);
  return (
    <span
      className="shrink-0 font-mono text-code-md text-fg tabular-nums"
      title={
        run.started_at
          ? "Elapsed since the run started, against its time limit"
          : "Waiting in the queue"
      }
    >
      <span className="sr-only">Elapsed </span>
      {formatClock(seconds)}
      <span className="text-fg-muted"> / {formatClock(run.time_limit_seconds)}</span>
    </span>
  );
}

function MainAction({ action }: { action: RunAction }) {
  switch (action.kind) {
    case "none":
      return null;
    case "starting":
      return (
        <Button size="sm" disabled className="shrink-0">
          <LoaderCircleIcon
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
          Starting…
        </Button>
      );
    case "stopping":
      return (
        <Button size="sm" variant="outline" disabled className="shrink-0">
          <LoaderCircleIcon
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
          Stopping…
        </Button>
      );
    case "stop":
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="sm" variant="outline" className="shrink-0" onClick={action.onStop}>
              <SquareIcon aria-hidden="true" />
              Stop run
            </Button>
          </TooltipTrigger>
          <TooltipContent>Stop this run (Ctrl .)</TooltipContent>
        </Tooltip>
      );
    case "run": {
      const disabled = action.disabledReason !== null;
      return (
        <div className="flex shrink-0 items-center gap-2">
          {disabled ? (
            <span id="run-disabled-reason" className="text-body-sm text-fg-muted">
              {action.disabledReason}
            </span>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button gets no pointer events; the wrapper keeps the tooltip. */}
              <span tabIndex={disabled ? 0 : -1} className={cn(disabled && "cursor-not-allowed")}>
                <Button
                  size="sm"
                  disabled={disabled}
                  aria-describedby={disabled ? "run-disabled-reason" : undefined}
                  onClick={action.onRun}
                >
                  <PlayIcon aria-hidden="true" />
                  {action.label ?? "Run"}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{disabled ? action.disabledReason : action.tooltip}</TooltipContent>
          </Tooltip>
        </div>
      );
    }
  }
}
