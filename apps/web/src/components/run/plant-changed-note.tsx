import { InfoIcon } from "lucide-react";

/**
 * A run keeps its values and results, but the drawing comes from the plant as it is described now
 * (design spec §16.2). Said whenever the two are not the same version.
 */
export function PlantChangedNote({ ran, now }: { ran: string; now: string }) {
  if (ran === now) return null;
  return (
    <p
      data-testid="plant-changed"
      className="flex shrink-0 items-start gap-2 border-b border-border bg-sunken px-3 py-1.5 text-body-sm text-fg-muted"
    >
      <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      The plant&apos;s description has changed since this run. The drawing shows the current one;
      the recorded values and results are the run&apos;s own.
    </p>
  );
}
