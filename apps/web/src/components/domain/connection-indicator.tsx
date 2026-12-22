import { CircleIcon, LoaderCircleIcon, RefreshCwIcon, WifiOffIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type ConnectionStatus = "connected" | "connecting" | "reconnecting" | "offline";

const STATES: Record<
  ConnectionStatus,
  { label: string; className: string; icon: typeof CircleIcon; spin?: boolean }
> = {
  // Normal is neutral (ISA-101): a healthy link should not draw the eye.
  connected: { label: "Connected", className: "text-fg-muted", icon: CircleIcon },
  connecting: {
    label: "Connecting",
    className: "text-fg-muted",
    icon: LoaderCircleIcon,
    spin: true,
  },
  reconnecting: {
    label: "Reconnecting",
    className: "border-warning-border bg-warning-surface text-warning-text",
    icon: RefreshCwIcon,
    spin: true,
  },
  offline: {
    label: "Offline",
    className: "border-danger-border bg-danger-surface text-danger-text",
    icon: WifiOffIcon,
  },
};

export interface ConnectionIndicatorProps {
  status: ConnectionStatus;
  /** What is connected, e.g. "API" or "Live run". */
  subject?: string;
  /** Override the status word, e.g. "Unavailable". */
  label?: string;
  /** Extra detail for the tooltip and screen readers, e.g. "API 0.1.0". */
  detail?: string;
  /** Icon only on phones; the words stay for screen readers and in the tooltip. */
  compact?: boolean;
  className?: string;
}

/**
 * Link status for the API now and live run streams from F4. Each state has its own icon shape
 * and word; abnormal states add amber or red. Announced politely when it changes.
 */
export function ConnectionIndicator({
  status,
  subject,
  label,
  detail,
  compact = false,
  className,
}: ConnectionIndicatorProps) {
  const state = STATES[status];
  const Icon = state.icon;
  const word = label ?? state.label;
  // Sentence case: "API connected", not "API Connected".
  const text = subject ? `${subject} ${word.charAt(0).toLowerCase()}${word.slice(1)}` : word;
  return (
    <span
      role="status"
      aria-live="polite"
      data-slot="connection-indicator"
      data-status={status}
      title={detail}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-sm border border-transparent px-1.5 text-label-md whitespace-nowrap",
        state.className,
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "size-3.5 shrink-0",
          status === "connected" && "size-2.5 fill-current",
          state.spin && "animate-spin",
        )}
      />
      <span className={cn(compact && "max-md:sr-only")}>{text}</span>
      {detail ? <span className="sr-only">, {detail}</span> : null}
    </span>
  );
}
