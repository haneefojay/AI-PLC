"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDownIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import type { LiveLogLine } from "./live-run";

const ROW_H = 22;

const LEVELS = {
  info: { icon: InfoIcon, word: "info", className: "text-fg-muted" },
  warning: { icon: TriangleAlertIcon, word: "warning", className: "text-warning-text" },
  error: { icon: OctagonXIcon, word: "error", className: "text-danger-text" },
} as const;

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/**
 * The run's log events, newest at the bottom, virtualised (design spec §13.6). It follows new
 * lines unless the engineer has scrolled up; stage and scenario changes are quiet separators.
 */
export function RunLog({ lines, empty }: { lines: readonly LiveLogLine[]; empty: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual returns functions on purpose
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 12,
  });

  useEffect(() => {
    if (following && lines.length) virtualizer.scrollToIndex(lines.length - 1, { align: "end" });
  }, [following, lines.length, virtualizer]);

  if (!lines.length) return <p className="p-3 text-body-md text-fg-muted">{empty}</p>;

  return (
    <div className="relative h-full min-h-0">
      <div
        ref={scrollRef}
        role="log"
        aria-label="Run log"
        tabIndex={0}
        className="h-full overflow-auto font-mono text-code-sm focus-visible:-outline-offset-2"
        onScroll={(event) => {
          const el = event.currentTarget;
          setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < ROW_H);
        }}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((row) => {
            const line = lines[row.index];
            const level = LEVELS[line.level];
            const Icon = level.icon;
            const quiet = line.kind !== "log";
            return (
              <div
                key={line.seq}
                className={cn(
                  "absolute inset-x-0 flex items-center gap-2 px-3",
                  quiet && "border-t border-border bg-sunken text-fg-muted",
                )}
                style={{ height: ROW_H, transform: `translateY(${row.start}px)` }}
              >
                <time
                  dateTime={line.ts}
                  title={formatDateTime(line.ts)}
                  className="shrink-0 text-fg-muted tabular-nums"
                >
                  {clock.format(new Date(line.ts))}
                </time>
                {quiet ? null : (
                  <span className={cn("flex w-16 shrink-0 items-center gap-1", level.className)}>
                    <Icon aria-hidden="true" className="size-3" />
                    {level.word}
                  </span>
                )}
                <span className="min-w-0 truncate" title={line.message}>
                  {line.message}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {!following ? (
        <Button
          size="xs"
          variant="outline"
          className="absolute right-3 bottom-2"
          onClick={() => setFollowing(true)}
        >
          <ArrowDownIcon aria-hidden="true" />
          Jump to latest
        </Button>
      ) : null}
    </div>
  );
}
