import { cn } from "@/lib/utils";

/**
 * Product mark: a ladder rung between two power rails, in the brand accent. Decorative: the
 * product name always sits next to it.
 */
export function ZoralogicMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 16"
      className={cn("h-4 w-5 text-primary", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
    >
      <path d="M2 1v14M18 1v14M2 8h4M14 8h4M8 4v8M12 4v8" />
    </svg>
  );
}
