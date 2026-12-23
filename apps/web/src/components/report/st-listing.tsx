import { cn } from "@/lib/utils";

/** The element id of a line, so that other parts of the page can scroll to it. */
export const stLineId = (line: number) => `st-line-${line}`;

/**
 * Every line of a program with its number, as plain text that can be read, selected and printed
 * without the editor (design spec §16.2). Numbers are not part of a selection.
 */
export function StListing({
  source,
  label,
  ids = false,
  className,
}: {
  source: string;
  label: string;
  /** Give each line its id. Off for the copy made for paper, so that ids stay unique. */
  ids?: boolean;
  className?: string;
}) {
  const lines = source.replace(/\n$/, "").split("\n");
  return (
    <ol aria-label={label} className={cn("st-listing font-mono text-code-md", className)}>
      {lines.map((text, i) => (
        <li key={i} id={ids ? stLineId(i + 1) : undefined} className="flex scroll-mt-4 gap-4">
          <span
            aria-hidden="true"
            className="w-10 shrink-0 text-right text-fg-muted select-none tabular-nums"
          >
            {i + 1}
          </span>
          <span className="min-w-0 break-words whitespace-pre-wrap">{text || "\u00a0"}</span>
        </li>
      ))}
    </ol>
  );
}
