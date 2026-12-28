"use client";

import type { PlantSummary, Run } from "@aiplc/ts-contracts";
import { BadgeCheckIcon, LoaderCircleIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { LEVEL_1, LEVEL_3, NO_PLANT } from "@/components/agent/agent-view";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isTerminal } from "@/lib/api/runs";
import { cn } from "@/lib/utils";

import { formatClock } from "./outcome";
import { timeLeftWords } from "./run-view";
import { StageTimeline, type TimelineRun } from "./stage-timeline";

/** The main action at the right end of the run bar (design spec §13.2). */
export type RunAction =
  | {
      kind: "run";
      /** Why Run cannot be pressed, shown beside it as text; null when it can. */
      disabledReason: string | null;
      tooltip: string;
      onRun: () => void;
      /** "Run" by default; "Run your draft" on the run route, "Generate and verify". */
      label?: string;
      /** The engineer must act: "Confirm spec v2" (design spec §14.1). */
      confirm?: boolean;
    }
  | { kind: "starting"; label?: string }
  | { kind: "stop"; onStop: () => void }
  | { kind: "stopping" }
  | { kind: "none" };

export type RunBarRun = TimelineRun &
  Pick<
    Run,
    "created_at" | "time_limit_seconds" | "finished_at" | "lane" | "estimated_seconds_left"
  >;

export interface RunBarProps {
  /** The reference plants; null while they load. */
  plants: readonly PlantSummary[] | null;
  /** Null: no plant (level 1). Undefined: not chosen yet. */
  plantId: string | null | undefined;
  composition?: "choose" | "locked";
  onCompose?: () => void;
  onPlantChange?: (plantId: string | null) => void;
  /** No plant change while a run is active, or on the run route. */
  plantLocked: boolean;
  run: RunBarRun | null;
  /** When the run was read from the API: its estimate of the time left counts from there. */
  runReadAt?: number;
  action: RunAction;
  /** At the start: opens the Program pane while it is collapsed, then the stages. */
  start?: ReactNode;
  /** Before the main action: opens the Runs pane while it is collapsed. */
  beforeAction?: ReactNode;
}

/** The select's value for "No plant": Radix keeps "" for "nothing chosen". */
const NONE = "none";
const COMPOSE = ":compose";

/** The group of the plants with real process times, which only a manual run uses (runs.md §12). */
const REAL_TIMES = "Level 3 at real process times: long manual runs";

/** Plant · stages · elapsed · Run or Stop run (design spec §13.2), 44 px. */
export function RunBar({
  plants,
  plantId,
  onPlantChange,
  composition,
  onCompose,
  plantLocked,
  run,
  runReadAt = 0,
  action,
  start,
  beforeAction,
}: RunBarProps) {
  const realTimes = (plants ?? []).filter((plant) => plant.rig_time_of !== null);
  const secondsLeft =
    run?.lane === "long" && !isTerminal(run.status) ? run.estimated_seconds_left : null;
  return (
    <div
      role="toolbar"
      aria-label="Run"
      aria-orientation="horizontal"
      data-slot="run-bar"
      className="@container/runbar shrink-0 border-b border-border bg-panel"
    >
      <div className="flex h-11 items-center gap-3 px-3 @max-[1240px]/runbar:gap-2">
        {start}
        <div className="flex shrink-0 items-center gap-2">
          <label
            htmlFor="run-plant"
            className="text-label-md text-fg-muted @max-[1240px]/runbar:sr-only"
          >
            Plant
          </label>
          <Select
            value={composition ? COMPOSE : plantId === null ? NONE : (plantId ?? "")}
            onValueChange={(value) =>
              value === COMPOSE ? onCompose?.() : onPlantChange?.(value === NONE ? null : value)
            }
            disabled={plantLocked || !plants || !onPlantChange}
          >
            <SelectTrigger id="run-plant" size="sm" className="w-52 @max-[1240px]/runbar:w-40">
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
              <SelectGroup>
                <SelectLabel>{LEVEL_1}</SelectLabel>
                <SelectItem value={NONE}>{NO_PLANT}</SelectItem>
              </SelectGroup>
              {onCompose || composition ? (
                <SelectGroup>
                  <SelectLabel>Level 2: confirmed plant with injected faults</SelectLabel>
                  <SelectItem value={COMPOSE}>
                    {composition === "locked" ? "Composed plant" : "Compose a plant"}
                  </SelectItem>
                </SelectGroup>
              ) : null}
              <SelectGroup>
                <SelectLabel>{LEVEL_3}</SelectLabel>
                {(plants ?? [])
                  .filter((plant) => plant.rig_time_of === null)
                  .map((plant) => (
                    <SelectItem key={plant.id} value={plant.id}>
                      {plant.name}
                    </SelectItem>
                  ))}
              </SelectGroup>
              {realTimes.length ? (
                <SelectGroup>
                  <SelectLabel>{REAL_TIMES}</SelectLabel>
                  {realTimes.map((plant) => (
                    <SelectItem key={plant.id} value={plant.id}>
                      {plant.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
            </SelectContent>
          </Select>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label="Run stages"
          className="min-w-0 flex-1 overflow-x-auto"
        >
          <StageTimeline run={run} />
        </div>
        {run ? <Elapsed run={run} limitGivesWay={secondsLeft !== null} /> : null}
        {secondsLeft !== null ? <TimeLeft seconds={secondsLeft} readAt={runReadAt} /> : null}
        {beforeAction}
        <MainAction action={action} />
      </div>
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

/**
 * `01:12 / 03:40`: since `started_at` (since `created_at` while queued) against the limit. On a
 * narrow bar the limit gives way to the time left, which says more.
 */
function Elapsed({ run, limitGivesWay }: { run: RunBarRun; limitGivesWay: boolean }) {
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
      <span className={cn("text-fg-muted", limitGivesWay && "@max-[1240px]/runbar:sr-only")}>
        {" "}
        / {formatClock(run.time_limit_seconds)}
      </span>
    </span>
  );
}

/** A long run says how long it still takes (design spec §13.2). */
function TimeLeft({ seconds, readAt }: { seconds: number; readAt: number }) {
  const now = useNowSecond(true);
  return (
    <span
      className="shrink-0 text-body-sm text-fg-muted tabular-nums"
      title="Estimated from the scenarios still to run"
    >
      {timeLeftWords(seconds, readAt ? Math.max(0, now - readAt) / 1000 : 0)}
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
          {action.label ?? "Starting…"}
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
                  variant={action.confirm ? "action" : "default"}
                  disabled={disabled}
                  aria-describedby={disabled ? "run-disabled-reason" : undefined}
                  onClick={action.onRun}
                >
                  {action.confirm ? (
                    <BadgeCheckIcon aria-hidden="true" />
                  ) : (
                    <PlayIcon aria-hidden="true" />
                  )}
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
