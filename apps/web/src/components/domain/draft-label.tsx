import { TriangleAlertIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export const DRAFT_LABEL_TEXT = "Draft — requires engineer review";

/**
 * Persistent label on every generated program, report and export (index §5, "Draft label").
 * Neutral plate with an amber icon: always visible without becoming an alarm that people learn
 * to ignore (ISA-101).
 */
export function DraftLabel({ className }: { className?: string }) {
  return (
    <span
      role="note"
      data-slot="draft-label"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border border-border-strong bg-sunken px-2 py-0.5 text-label-md text-fg",
        className,
      )}
    >
      <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0 text-warning-text" />
      {DRAFT_LABEL_TEXT}
    </span>
  );
}
