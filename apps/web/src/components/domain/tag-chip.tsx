import { cn } from "@/lib/utils";

export interface TagChipProps {
  /** The tag exactly as defined in the I/O spec, e.g. `START_PB`. */
  tag: string;
  /** IEC 61131-3 address, e.g. `%IX0.0`. */
  address?: string;
  /** Live value at the current scan or trace cursor, e.g. `1`, `TRUE`, `412 NTU`. */
  value?: string;
  /** The signal is energised (active output or true input) right now. */
  energised?: boolean;
  className?: string;
}

/**
 * A tag shown as an engraved legend plate: name, address and optional live value in fixed
 * segments, always monospace and never re-cased (ai-plc-ui §4). Energised signals use the
 * dedicated magenta plus the word "energised" for screen readers, never colour alone.
 */
export function TagChip({ tag, address, value, energised = false, className }: TagChipProps) {
  return (
    <span
      data-slot="tag-chip"
      data-energised={energised || undefined}
      className={cn(
        "inline-flex max-w-full items-stretch overflow-hidden rounded-sm border font-mono text-code-md whitespace-nowrap",
        energised
          ? "border-energised-border bg-energised-surface text-energised-text"
          : "border-border-strong bg-panel text-fg",
        className,
      )}
    >
      <span className="truncate px-1.5 font-semibold">{tag}</span>
      {address ? (
        <span
          className={cn(
            "border-l px-1.5",
            energised ? "border-energised-border" : "border-border-strong bg-sunken text-fg-muted",
          )}
        >
          {address}
        </span>
      ) : null}
      {value !== undefined ? (
        <span
          className={cn(
            "border-l px-1.5 tabular-nums",
            energised ? "border-energised-border" : "border-border-strong",
          )}
        >
          <span className="sr-only">value </span>
          {value}
        </span>
      ) : null}
      {energised ? <span className="sr-only">, energised</span> : null}
    </span>
  );
}
