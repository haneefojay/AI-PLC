import type { StatusTone } from "@/components/domain/status-badge";
import { countDiagnostics, summariseCounts } from "@/components/editor/diagnostics";
import { formatClock, formatSeconds } from "@/components/editor/format";
import type { CompileState } from "@/components/editor/use-compile";

export interface SummaryLabel {
  tone: StatusTone;
  label: string;
  busy?: boolean;
}

export type SummaryInput = Pick<
  CompileState,
  | "outcome"
  | "failure"
  | "compiling"
  | "elapsedMs"
  | "stale"
  | "edited"
  | "online"
  | "rateLimitSecondsLeft"
  | "autoCompile"
> & {
  readOnly: boolean;
  /** "strucpp 1.0.0" once known. */
  compilerLabel: string | null;
};

const FAILURE_BADGES: Record<string, string> = {
  service_unavailable: "Compiler unavailable",
  timeout: "Timed out after 10 s",
  network_error: "Could not reach the API",
  payload_too_large: "Over 64 KiB",
};

/**
 * The compile badge in the editor toolbar (design spec §6 table). `null` for read-only examples,
 * which show a Read-only badge instead.
 */
export function toolbarBadge(input: SummaryInput): SummaryLabel | null {
  if (input.readOnly) return null;
  if (input.compiling) {
    return { tone: "neutral", label: `Compiling · ${formatSeconds(input.elapsedMs)}`, busy: true };
  }
  if (!input.online) return { tone: "danger", label: "Offline" };
  if (input.rateLimitSecondsLeft > 0) {
    return { tone: "warning", label: `Compile limit · ${input.rateLimitSecondsLeft} s` };
  }
  if (input.failure) {
    return {
      tone: "danger",
      label: FAILURE_BADGES[input.failure.error.code] ?? "Compile failed",
    };
  }
  if (input.outcome && input.stale) {
    return {
      tone: "neutral",
      label: input.autoCompile ? "Edited · compiles when you pause" : "Edited · not compiled",
    };
  }
  if (input.outcome) {
    const { result } = input.outcome;
    const counts = countDiagnostics(result.diagnostics);
    if (!result.ok) return { tone: "danger", label: summariseCounts(counts) };
    if (counts.warnings > 0) {
      return { tone: "warning", label: `Compiled · ${summariseCounts(counts)}` };
    }
    return { tone: "success", label: `Compiled · ${summariseCounts(counts)}` };
  }
  if (input.edited && input.autoCompile) {
    return { tone: "neutral", label: "Edited · compiles when you pause" };
  }
  return { tone: "neutral", label: "Not compiled" };
}

/** The compile item of the status bar (design spec §6 table, last column). */
export function statusBarCompile(input: SummaryInput): SummaryLabel {
  if (input.readOnly) return { tone: "neutral", label: "Example · read-only" };
  if (input.compiling) {
    return {
      tone: "neutral",
      label: input.compilerLabel ? `Compiling · ${input.compilerLabel}` : "Compiling",
      busy: true,
    };
  }
  // The connection item beside it already reads "Offline · edits kept in this browser".
  if (!input.online) return { tone: "neutral", label: "Compiling paused: offline" };
  if (input.rateLimitSecondsLeft > 0) return { tone: "warning", label: "Paused: compile limit" };
  if (input.failure) {
    const { status } = input.failure.error;
    return {
      tone: "danger",
      label: status !== null ? `Compile failed: ${status}` : "Compile failed: API not reachable",
    };
  }
  if (input.outcome && input.stale) return { tone: "neutral", label: "Edited after last compile" };
  if (input.outcome) {
    const { result, finishedAt } = input.outcome;
    const when = `${formatClock(finishedAt)} · ${formatSeconds(result.duration_ms)}`;
    return result.ok
      ? { tone: "neutral", label: `Compiled ${when}` }
      : { tone: "danger", label: `Failed ${when}` };
  }
  return { tone: "neutral", label: "Not compiled" };
}
