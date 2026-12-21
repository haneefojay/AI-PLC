import type { FailureCategory, RunStatus } from "@aiplc/ts-contracts";
import {
  CircleCheckIcon,
  ClockIcon,
  OctagonXIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";

import { StatusBadge, type StatusTone } from "@/components/domain/status-badge";

/**
 * Run outcomes in words, tones and icons (design spec §13.7). Only `passed` ever uses the
 * success tone; a run that did not pass never shows a green summary (index §5, no false pass).
 */

export interface OutcomeLook {
  tone: StatusTone;
  icon: LucideIcon;
  word: string;
  /** In progress: the icon spins (static under reduced motion). */
  busy: boolean;
}

const LIVE: Record<"queued" | "compiling" | "simulating" | "evaluating", string> = {
  queued: "Queued",
  compiling: "Compiling",
  simulating: "Simulating",
  evaluating: "Evaluating",
};

export function outcomeLook(
  status: RunStatus,
  failureCategory: FailureCategory | null | undefined,
): OutcomeLook {
  switch (status) {
    case "passed":
      return { tone: "success", icon: CircleCheckIcon, word: "Passed", busy: false };
    case "failed":
      return {
        tone: "danger",
        icon: OctagonXIcon,
        word: failureCategory === "compile_error" ? "Did not compile" : "Failed",
        busy: false,
      };
    case "cancelled":
      return { tone: "warning", icon: TriangleAlertIcon, word: "Cancelled", busy: false };
    case "timed_out":
      return { tone: "warning", icon: TriangleAlertIcon, word: "Timed out", busy: false };
    case "error":
      return { tone: "warning", icon: TriangleAlertIcon, word: "Could not verify", busy: false };
    case "queued":
      return { tone: "neutral", icon: ClockIcon, word: LIVE.queued, busy: false };
    default:
      return { tone: "neutral", icon: ClockIcon, word: LIVE[status], busy: true };
  }
}

/** The outcome, or the live stage with a spinner, as a badge. */
export function OutcomeBadge({
  status,
  failureCategory,
  className,
}: {
  status: RunStatus;
  failureCategory?: FailureCategory | null;
  className?: string;
}) {
  const look = outcomeLook(status, failureCategory);
  return (
    <StatusBadge
      tone={look.tone}
      icon={look.icon}
      label={look.word}
      busy={look.busy}
      className={className}
    />
  );
}

/** `mm:ss` (or `h:mm:ss`), for elapsed times and limits. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** The first eight hex digits of a hash, for compact display (full hash on hover and in reports). */
export function shortSha(sha: string): string {
  return sha.replace(/^sha256:/, "").slice(0, 8);
}
