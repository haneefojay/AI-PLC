import { ClockIcon, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { StatusBadge, type StatusTone } from "./status-badge";

/** Run outcomes for a program verdict (runs.v1 statuses plus the not-yet-run states). */
export type VerificationOutcome =
  "passed" | "failed" | "error" | "timed_out" | "cancelled" | "running" | "queued" | "not_verified";

/** Verification levels from ADR-0008 (Proposed): labels may be renamed when it is accepted. */
export type VerificationLevel = 1 | 2 | 3;

export const VERIFICATION_LEVELS: Record<VerificationLevel, string> = {
  1: "Specification checks",
  2: "Closed-loop simulation",
  3: "Reference plant",
};

const OUTCOMES: Record<
  VerificationOutcome,
  { tone: StatusTone; label: string; icon?: LucideIcon; busy?: boolean }
> = {
  passed: { tone: "success", label: "Verified" },
  failed: { tone: "danger", label: "Failed" },
  // The run itself broke (sandbox, worker): abnormal, but says nothing about the logic. Words
  // and tones follow design spec §13.7: nothing is concluded, so amber, never neutral or green.
  error: { tone: "warning", label: "Could not verify" },
  timed_out: { tone: "warning", label: "Timed out" },
  cancelled: { tone: "warning", label: "Cancelled" },
  running: { tone: "neutral", label: "Verifying", busy: true },
  queued: { tone: "neutral", label: "Queued", icon: ClockIcon },
  not_verified: { tone: "warning", label: "Not verified" },
};

export interface VerificationBadgeProps {
  outcome: VerificationOutcome;
  /** Level reached; shown only for a finished verdict (passed or failed). */
  level?: VerificationLevel;
  className?: string;
}

/**
 * The verdict for a program: outcome plus the verification level it was reached at. Only a
 * `passed` outcome is ever shown in the success tone (index §5: no false pass).
 */
export function VerificationBadge({ outcome, level, className }: VerificationBadgeProps) {
  const spec = OUTCOMES[outcome];
  const showLevel = level !== undefined && (outcome === "passed" || outcome === "failed");
  return (
    <span
      data-slot="verification-badge"
      data-outcome={outcome}
      className={cn("inline-flex items-stretch", className)}
    >
      <StatusBadge
        tone={spec.tone}
        label={spec.label}
        icon={spec.icon}
        busy={spec.busy}
        className={cn(showLevel && "rounded-r-none")}
      />
      {showLevel ? (
        <span className="inline-flex items-center rounded-r-sm border border-l-0 border-border-strong bg-panel px-1.5 text-label-sm text-fg">
          <span className="sr-only">at verification </span>
          {`Level ${level}: ${VERIFICATION_LEVELS[level]}`}
        </span>
      ) : null}
    </span>
  );
}
