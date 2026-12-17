"use client";

import { Slider as SliderPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A single-thumb slider on the Radix primitive (keyboard, pointer and ARIA from Radix), restyled
 * with tokens: a 4 px `sunken` rail, the done part in `fg-muted`, a ringed thumb. `marks` are
 * drawn on the rail as short ticks (for example where faults start and end).
 */
function Slider({
  className,
  marks,
  valueText,
  "aria-label": ariaLabel,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  /** Positions on the rail, as fractions 0–1. */
  marks?: { at: number; label: string }[];
  /** The value in words for screen readers ("8.40 seconds"). */
  valueText?: string;
}) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        "relative flex h-6 touch-none items-center select-none data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1 w-full grow rounded-full bg-sunken outline outline-1 outline-border">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-fg-muted" />
        {marks?.map((m) => (
          <span
            key={`${m.at}-${m.label}`}
            data-part="mark"
            title={m.label}
            className="absolute -top-1 h-3 w-0.5 -translate-x-1/2 bg-warning"
            style={{ left: `${m.at * 100}%` }}
          />
        ))}
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className="relative block size-3.5 rounded-full border-2 border-fg bg-panel before:absolute before:-inset-[7px] before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        aria-label={ariaLabel}
        aria-valuetext={valueText}
      />
    </SliderPrimitive.Root>
  );
}

export { Slider };
