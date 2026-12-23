import type { BenchmarkRate, BenchmarkSummary } from "@aiplc/ts-contracts";

import { cn } from "@/lib/utils";

import { rateWords, STAGE_WORDS } from "./words";

const TICKS = [0, 25, 50, 75, 100];

/**
 * Held-out and visible pass rates per stage on one 0–100 % scale (design spec §16.4). Filled and
 * outlined in neutral ink: a rate is neither a pass nor a failure. Every bar carries its counts, and
 * the same numbers are in the table beside it, so the drawing itself is hidden from screen readers.
 */
export function RateChart({ stages }: { stages: BenchmarkSummary["stages"] }) {
  return (
    <figure aria-hidden="true" data-slot="rate-chart" className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-r-xs bg-fg-muted" /> Held-out scenario
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-r-xs border-[1.5px] border-fg-muted" /> Visible
          scenarios
        </span>
      </figcaption>
      <div className="grid gap-x-3 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]">
        {stages.map((s) => (
          <div key={s.stage} className="contents">
            <span className="flex items-center text-body-md max-sm:pt-2 sm:justify-end sm:py-2 sm:text-right">
              {STAGE_WORDS[s.stage].name}
            </span>
            <div className="relative flex flex-col justify-center gap-0.5 border-l border-border-strong py-2">
              <Grid />
              <Bar rate={s.held_out} filled />
              <Bar rate={s.visible} />
            </div>
          </div>
        ))}
        <span className="max-sm:hidden" />
        <div className="relative h-5 text-code-sm text-fg-muted">
          {TICKS.map((t) => (
            <span
              key={t}
              className={cn(
                "absolute top-1 font-mono",
                t === 100 ? "right-0" : t === 0 ? "left-0" : "-translate-x-1/2",
                t % 50 && "max-sm:hidden",
              )}
              style={t % 100 === 0 ? undefined : { left: `${t}%` }}
            >
              {t === 100 ? "100 %" : t}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

function Grid() {
  return TICKS.slice(1).map((t) => (
    <span
      key={t}
      className="absolute inset-y-0 border-l border-border"
      style={t === 100 ? { right: 0 } : { left: `${t}%` }}
    />
  ));
}

function Bar({ rate, filled = false }: { rate: BenchmarkRate; filled?: boolean }) {
  const width = (rate.rate ?? 0) * 100;
  // A long bar has no room after its end, so its label sits before the next bar's start inside it.
  const inside = width > 70;
  return (
    <div className="relative h-5">
      <div
        className={cn(
          "absolute inset-y-0.5 left-0 rounded-r",
          filled ? "bg-fg-muted" : "border-[1.5px] border-l-0 border-fg-muted bg-panel",
        )}
        style={{ width: `${width}%` }}
      />
      <span
        className={cn(
          "absolute inset-y-0 flex items-center px-1.5 font-mono text-code-sm whitespace-nowrap",
          inside && filled ? "text-panel" : "text-fg",
        )}
        style={inside ? { right: `${100 - width}%` } : { left: `${width}%` }}
      >
        <span className={cn(!inside && "bg-panel px-0.5")}>{rateWords(rate)}</span>
      </span>
    </div>
  );
}
