"use client";

import type { LadderModel, LadderSourceMap } from "@aiplc/ts-contracts";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { usePersistentFlag } from "@/lib/use-persistent-flag";
import { cn } from "@/lib/utils";

import type { LadderSelection } from "./ladder-model";

export const ST_STRIP_KEY = "zoralogic-ladder-st-strip";

export interface StripLine {
  /** The line's number in the shown ST; null for a line that an edit removes. */
  number: number | null;
  text: string;
  change?: "added" | "removed";
}

export interface StStripProps {
  model: LadderModel;
  source: string;
  sourceMap: LadderSourceMap;
  selection: LadderSelection | null;
  /** The lines of the selected rung when an edit changes them, with what changed. */
  lines?: readonly StripLine[];
  /** Opens the ST view on these lines. */
  onShowInSt?: () => void;
}

/** The selected rung's Structured Text under the ladder (design spec §15.4). */
export function StStrip({ model, source, sourceMap, selection, lines, onShowInSt }: StStripProps) {
  const [open, setOpen] = usePersistentFlag(ST_STRIP_KEY, true);
  const id = useId();
  const index = model.rungs.findIndex((rung) => rung.id === selection?.rung);
  const range = sourceMap.find((r) => r.rung === selection?.rung);
  const shown: readonly StripLine[] =
    lines ??
    (range
      ? source
          .split("\n")
          .slice(range.start_line - 1, range.end_line)
          .map((text, i) => ({ number: range.start_line + i, text }))
      : []);
  const where = range
    ? range.start_line === range.end_line
      ? `line ${range.start_line}`
      : `lines ${range.start_line}–${range.end_line}`
    : null;
  return (
    <section
      data-slot="st-strip"
      aria-label="Structured Text of the selected rung"
      className="shrink-0 border-t border-border bg-panel"
    >
      <div className="flex h-7 items-center gap-2 px-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex h-6 min-w-0 items-center gap-1 rounded-sm px-1 text-label-md hover:bg-sunken"
        >
          {open ? (
            <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          Structured Text
        </button>
        {range ? (
          <span className="min-w-0 truncate text-body-sm text-fg-muted">
            Rung {index + 1} · <span className="font-mono">{range.rung}</span> · {where}
          </span>
        ) : (
          <span className="min-w-0 truncate text-body-sm text-fg-muted">
            Select a rung to see its lines.
          </span>
        )}
        {range && onShowInSt ? (
          <Button size="xs" variant="ghost" className="ml-auto shrink-0" onClick={onShowInSt}>
            Show in ST
          </Button>
        ) : null}
      </div>
      <div id={id} hidden={!open}>
        {shown.length ? (
          // Up to six lines, then it scrolls; focusable so that the keyboard can scroll it.
          <div
            role="group"
            aria-label="Lines"
            tabIndex={0}
            className="max-h-[7.5rem] overflow-auto border-t border-border bg-sunken py-1 font-mono text-code-md"
          >
            {shown.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "flex w-max min-w-full pr-3 whitespace-pre",
                  line.change === "added" && "bg-diff-add",
                  line.change === "removed" && "bg-diff-del",
                )}
              >
                <span className="w-10 shrink-0 pr-2 text-right text-fg-muted select-none">
                  {line.number}
                </span>
                {lines ? (
                  <span className="w-4 shrink-0 select-none" aria-hidden="true">
                    {line.change === "added" ? "+" : line.change === "removed" ? "−" : ""}
                  </span>
                ) : null}
                {line.change ? (
                  <span className="sr-only">
                    {line.change === "added" ? "Added: " : "Removed: "}
                  </span>
                ) : null}
                {line.text}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
