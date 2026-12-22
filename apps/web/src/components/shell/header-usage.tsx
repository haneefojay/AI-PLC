"use client";

import { useQuery } from "@tanstack/react-query";
import { TriangleAlertIcon } from "lucide-react";

import { useMe } from "@/components/session/session";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usageQuery } from "@/lib/api/runs";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";

/**
 * "Runs today 3 of 50" (design spec §13.13): the daily run count, with the active runs and the
 * reset time on hover. Warning when none are left. Signed in only.
 */
export function HeaderUsage() {
  const me = useMe();
  const usage = useQuery({ ...usageQuery, enabled: !!me.data });
  const runs = usage.data?.runs;
  if (!me.data || !runs) return null;
  const none = runs.remaining_today <= 0;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          data-testid="header-usage"
          className={cn(
            "hidden items-center gap-1 rounded-sm px-1.5 text-body-sm md:flex",
            none ? "text-warning-text" : "text-fg-muted",
          )}
        >
          {none ? <TriangleAlertIcon aria-hidden="true" className="size-3.5" /> : null}
          Runs today{" "}
          <span className="font-mono tabular-nums">
            {runs.used_today} of {runs.daily_limit}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {runs.active} of {runs.concurrent_limit} active · the count resets at{" "}
        {formatTime(runs.resets_at)}
      </TooltipContent>
    </Tooltip>
  );
}
