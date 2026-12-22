"use client";

import { CheckIcon, CircleDotIcon, CircleIcon, LockIcon } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { Stage, StageState } from "./agent-view";

const MARKS: Record<StageState, typeof CheckIcon> = {
  done: CheckIcon,
  current: CircleDotIcon,
  todo: CircleIcon,
  locked: LockIcon,
};
const STATE_WORDS: Record<StageState, string> = {
  done: "done",
  current: "current",
  todo: "not started",
  locked: "locked",
};

/** Describe › Spec › Generate & verify (design spec §14.1): where the work is, and the way there. */
export function StageBar({
  stages,
  onSelect,
}: {
  stages: readonly Stage[];
  onSelect: (id: Stage["id"]) => void;
}) {
  return (
    <nav aria-label="Stages" className="shrink-0">
      <ol className="flex items-center">
        {stages.map((stage, i) => {
          const Icon = MARKS[stage.state];
          const locked = stage.state === "locked";
          const button = (
            <button
              type="button"
              aria-disabled={locked || undefined}
              aria-current={stage.state === "current" ? "step" : undefined}
              data-stage={stage.id}
              data-state={stage.state}
              onClick={() => (locked ? undefined : onSelect(stage.id))}
              aria-label={[stage.name, STATE_WORDS[stage.state], stage.detail]
                .filter(Boolean)
                .join(", ")}
              className={cn(
                "flex h-7 items-center gap-1 rounded-sm px-1.5 text-label-md whitespace-nowrap",
                stage.state === "current" ? "text-fg" : "text-fg-muted",
                locked ? "cursor-not-allowed" : "hover:bg-sunken hover:text-fg",
              )}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              {stage.name}
              {stage.detail ? (
                <span className="text-body-sm text-fg-muted @max-[1240px]/runbar:sr-only">
                  · {stage.detail}
                </span>
              ) : null}
            </button>
          );
          return (
            <li key={stage.id} className="flex items-center">
              {i ? (
                <span aria-hidden="true" className="text-fg-muted">
                  ›
                </span>
              ) : null}
              {locked ? (
                <Tooltip>
                  <TooltipTrigger asChild>{button}</TooltipTrigger>
                  <TooltipContent>Confirm a spec first</TooltipContent>
                </Tooltip>
              ) : (
                button
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
