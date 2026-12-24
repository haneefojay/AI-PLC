import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The 24 px status bar (design spec §5.8): connection, run or compile state, cursor, language,
 * size and toolchain versions, separated by 1 px rules. `start` items sit left, `end` items right.
 * When both do not fit, `start` keeps its room: it says what is happening.
 */
export function StatusBar({ start, end }: { start: ReactNode; end?: ReactNode }) {
  return (
    <footer
      aria-label="Status"
      data-slot="status-bar"
      className="@container/status flex h-6 shrink-0 items-stretch overflow-hidden border-t border-border bg-panel text-body-sm text-fg-muted"
    >
      <div className="flex shrink-0 items-stretch">{start}</div>
      {end ? <div className="ml-auto flex min-w-0 items-stretch">{end}</div> : null}
    </footer>
  );
}

export type StatusTone = "neutral" | "danger" | "warning";

const TONES: Record<StatusTone, string> = {
  neutral: "text-fg-muted",
  danger: "text-danger-text",
  warning: "text-warning-text",
};

export function StatusBarItem({
  tone = "neutral",
  className,
  children,
  ...props
}: { tone?: StatusTone } & ComponentProps<"span">) {
  return (
    <span
      data-tone={tone}
      className={cn(
        "flex items-center gap-1.5 border-r border-border px-2 whitespace-nowrap [&_svg]:size-3.5 [&_svg]:shrink-0",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** A status bar item that opens details (compiler, runtime). */
export function StatusBarButton({
  tone = "neutral",
  className,
  children,
  ...props
}: { tone?: StatusTone } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-tone={tone}
      className={cn(
        "flex items-center gap-1.5 border-l border-border px-2 whitespace-nowrap hover:bg-sunken hover:text-fg focus-visible:-outline-offset-2 [&_svg]:size-3.5",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
