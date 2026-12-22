"use client";

import type { Diagnostic } from "@aiplc/ts-contracts";
import {
  CircleCheckIcon,
  InfoIcon,
  LoaderCircleIcon,
  OctagonXIcon,
  TriangleAlertIcon,
  WifiOffIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode, type Ref } from "react";

import { ErrorState } from "@/components/domain/error-state";
import type { ApiError } from "@/lib/api/errors";
import { MAX_SOURCE_BYTES } from "@/lib/api/toolchain";
import { cn } from "@/lib/utils";

import {
  announceResult,
  countDiagnostics,
  isUnlocated,
  locationLabel,
  orderDiagnostics,
} from "./diagnostics";
import { formatClock, formatKiB, formatSeconds } from "./format";
import type { CompileFailure, CompileOutcome } from "./use-compile";

export interface ProblemsListProps {
  outcome: CompileOutcome | null;
  failure: CompileFailure | null;
  compiling: boolean;
  elapsedMs: number;
  /** The text changed since `outcome`. */
  stale: boolean;
  /** The editor holds no text at all. */
  empty: boolean;
  /** Read-only examples are not compiled. */
  readOnly?: boolean;
  online: boolean;
  rateLimitSecondsLeft: number;
  autoCompile: boolean;
  /** "strucpp 1.0.0", for the compiling line before any result exists. */
  compilerLabel?: string | null;
  /** UTF-8 size of the current text, for the 413 state. */
  sourceBytes: number;
  fileName: string;
  onSelectProblem: (diagnostic: Diagnostic) => void;
  onRetry: () => void;
  /** The list element, so Ctrl Shift M can move focus to it. */
  listRef?: Ref<HTMLDivElement>;
  /** False where the screen renders `CompileAnnouncement` itself, outside a pane that collapses. */
  announce?: boolean;
}

const ERROR_TITLES: Record<string, string> = {
  service_unavailable: "The compiler is unavailable",
  timeout: "The compile timed out after 10 s",
  network_error: "Could not reach the Zoralogic API",
  rate_limited: "Compile limit reached",
};

/**
 * Compiler diagnostics linked to their lines (design spec §5.4). Messages are the compiler's own,
 * unchanged; severity is shown by icon and word, never colour alone. Selecting a row (click,
 * Enter) moves the editor to the problem.
 */
export function ProblemsList(props: ProblemsListProps) {
  const {
    outcome,
    failure,
    compiling,
    elapsedMs,
    stale,
    empty,
    readOnly = false,
    online,
    rateLimitSecondsLeft,
    autoCompile,
    compilerLabel,
    sourceBytes,
    fileName,
    onSelectProblem,
    onRetry,
    listRef,
    announce = true,
  } = props;

  const compiler = outcome
    ? `${outcome.result.compiler.name} ${outcome.result.compiler.version}`
    : (compilerLabel ?? "the compiler");

  let status: ReactNode = null;
  if (readOnly) {
    status = <Note icon={InfoIcon}>Examples are not compiled until you edit a copy.</Note>;
  } else if (!online) {
    status = (
      <Note icon={WifiOffIcon} tone="danger">
        Offline. Compiling resumes when you are back online
        {outcome ? `; the problems below are from ${formatClock(outcome.finishedAt)}.` : "."}
      </Note>
    );
  } else if (failure?.error.code === "rate_limited" && rateLimitSecondsLeft > 0) {
    status = (
      <div
        role="status"
        className="flex items-start gap-2 border-b border-warning-border bg-warning-surface px-3 py-2 text-body-sm text-fg"
      >
        <TriangleAlertIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-warning-text"
        />
        <p>
          <span className="font-semibold">Compile limit reached.</span> {failure.error.message} You
          can compile again in{" "}
          <span className="font-mono tabular-nums">{rateLimitSecondsLeft} s</span>.
        </p>
      </div>
    );
  } else if (failure) {
    status = <FailureState failure={failure} sourceBytes={sourceBytes} onRetry={onRetry} />;
  } else if (compiling) {
    status = (
      <Note icon={LoaderCircleIcon} busy>
        Compiling with {compiler} · {formatSeconds(elapsedMs)}. Typing is not blocked.
      </Note>
    );
  } else if (outcome && stale) {
    status = (
      <Note icon={InfoIcon}>
        Edited after the compile at {formatClock(outcome.finishedAt)}.{" "}
        {autoCompile
          ? "It compiles again when you pause."
          : "Press Compile (Ctrl B) to update the problems."}
      </Note>
    );
  }

  let body: ReactNode;
  if (readOnly) {
    body = null;
  } else if (!outcome) {
    body =
      compiling || failure ? null : (
        <p className="px-3 py-3 text-body-md text-fg-muted">
          {empty
            ? "Nothing compiled yet. Problems from the compiler appear here, linked to their lines."
            : `Not compiled yet. Press Compile (Ctrl B)${autoCompile ? ", or pause typing for 1.5 s" : ""}.`}
        </p>
      );
  } else {
    body = (
      <ResultList
        outcome={outcome}
        dimmed={stale || compiling || failure !== null || !online}
        fileName={fileName}
        onSelectProblem={onSelectProblem}
        listRef={listRef}
      />
    );
  }

  return (
    <div data-slot="problems-list" className="flex min-h-0 flex-1 flex-col">
      {announce ? <CompileAnnouncement outcome={outcome} /> : null}
      {status}
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </div>
  );
}

/** "strucpp 1.0.0 · 1.9 s · 10:14:07": which compiler produced the shown result, and when. */
export function ResultStamp({ outcome }: { outcome: CompileOutcome | null }) {
  if (!outcome) return null;
  const { compiler, duration_ms } = outcome.result;
  return (
    <span className="font-mono text-code-sm text-fg-muted tabular-nums">
      {compiler.name} {compiler.version} · {formatSeconds(duration_ms)} ·{" "}
      {formatClock(outcome.finishedAt)}
    </span>
  );
}

function FailureState({
  failure,
  sourceBytes,
  onRetry,
}: {
  failure: CompileFailure;
  sourceBytes: number;
  onRetry: () => void;
}) {
  const { error } = failure;
  const title =
    error.code === "payload_too_large"
      ? `Program is over ${formatKiB(MAX_SOURCE_BYTES)} (${formatKiB(sourceBytes)})`
      : (ERROR_TITLES[error.code] ?? "The compile did not run");
  return (
    <div className="flex flex-col gap-1.5 border-b border-border p-3">
      <ErrorState title={title} error={error satisfies ApiError} onRetry={onRetry} />
      <p className="text-body-sm text-fg-muted">
        {error.code === "payload_too_large"
          ? "Shorten the program below the limit, then compile again."
          : "Your program is kept in this browser; nothing was lost."}
      </p>
    </div>
  );
}

function ResultList({
  outcome,
  dimmed,
  fileName,
  onSelectProblem,
  listRef,
}: {
  outcome: CompileOutcome;
  dimmed: boolean;
  fileName: string;
  onSelectProblem: (diagnostic: Diagnostic) => void;
  listRef?: Ref<HTMLDivElement>;
}) {
  const { result } = outcome;
  const ordered = useMemo(() => orderDiagnostics(result.diagnostics), [result.diagnostics]);
  const counts = countDiagnostics(ordered);
  const [active, setActive] = useState(0);
  const baseId = useId();

  if (ordered.length === 0) {
    return (
      <div
        className={cn("flex items-start gap-2 px-3 py-3", dimmed && "opacity-60")}
        data-testid="problems-clean"
      >
        <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-text" />
        <div>
          <p className="text-title-sm text-fg">No problems.</p>
          <p className="text-body-sm text-fg-muted">
            Compiled <span className="font-mono">{fileName}</span> with {result.compiler.name}{" "}
            {result.compiler.version} in {formatSeconds(result.duration_ms)}.
          </p>
        </div>
      </div>
    );
  }

  const activeIndex = Math.min(active, ordered.length - 1);
  const select = (index: number) => {
    setActive(index);
    onSelectProblem(ordered[index]);
  };

  return (
    <div className={cn("flex flex-col", dimmed && "opacity-60")}>
      <div
        aria-hidden="true"
        className="grid grid-cols-[6.5rem_1fr_auto] gap-3 border-b border-border px-3 py-1 text-label-sm text-fg-muted"
      >
        <span className="pl-6">Severity</span>
        <span>Message, as reported by the compiler</span>
        <span className="text-right">Location</span>
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={`Problems: ${announceResult(counts).replace(/^Compile failed with |^Compiled with /, "")}`}
        aria-activedescendant={`${baseId}-${activeIndex}`}
        tabIndex={0}
        onKeyDown={(event) => {
          const last = ordered.length - 1;
          const move: Record<string, number> = {
            ArrowDown: Math.min(last, activeIndex + 1),
            ArrowUp: Math.max(0, activeIndex - 1),
            Home: 0,
            End: last,
          };
          if (event.key in move) {
            event.preventDefault();
            setActive(move[event.key]);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            select(activeIndex);
          }
        }}
        className="group/list outline-none"
      >
        {ordered.map((diagnostic, index) => (
          <ProblemRow
            key={index}
            id={`${baseId}-${index}`}
            diagnostic={diagnostic}
            active={index === activeIndex}
            onSelect={() => select(index)}
          />
        ))}
      </div>
      {counts.errors === 0 && counts.warnings > 0 ? (
        <p className="px-3 py-2 text-body-sm text-fg-muted">
          Warnings do not stop the program from compiling.
        </p>
      ) : null}
      {ordered.some(isUnlocated) ? (
        <p className="px-3 py-2 text-body-sm text-fg-muted">
          The compiler gave no line for this error. It is shown at the end of the file.
        </p>
      ) : null}
    </div>
  );
}

const SEVERITY = {
  error: { icon: OctagonXIcon, word: "Error", className: "text-danger-text" },
  warning: { icon: TriangleAlertIcon, word: "Warning", className: "text-warning-text" },
  info: { icon: InfoIcon, word: "Note", className: "text-fg-muted" },
} as const;

function ProblemRow({
  id,
  diagnostic,
  active,
  onSelect,
}: {
  id: string;
  diagnostic: Diagnostic;
  active: boolean;
  onSelect: () => void;
}) {
  const severity = SEVERITY[diagnostic.severity];
  const Icon = severity.icon;
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      data-severity={diagnostic.severity}
      onClick={onSelect}
      className={cn(
        "grid cursor-pointer grid-cols-[6.5rem_1fr_auto] items-start gap-3 border-b border-border px-3 py-1.5 hover:bg-sunken",
        active && "bg-sunken shadow-[inset_2px_0_0_var(--fg)]",
        active &&
          "group-focus-visible/list:outline-2 group-focus-visible/list:-outline-offset-2 group-focus-visible/list:outline-primary",
      )}
    >
      <span className={cn("flex items-center gap-2 text-label-md", severity.className)}>
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {severity.word}
      </span>
      <span className="font-mono text-code-md break-words text-fg">{diagnostic.message}</span>
      <span className="font-mono text-code-sm whitespace-nowrap text-fg-muted tabular-nums">
        {locationLabel(diagnostic)}
      </span>
    </div>
  );
}

function Note({
  icon: Icon,
  busy = false,
  tone = "neutral",
  children,
}: {
  icon: typeof InfoIcon;
  busy?: boolean;
  tone?: "neutral" | "danger";
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 border-b border-border px-3 py-1.5 text-body-sm",
        tone === "danger" ? "text-danger-text" : "text-fg-muted",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("size-4 shrink-0", busy && "animate-spin motion-reduce:animate-none")}
      />
      <span>{children}</span>
    </p>
  );
}

/** Announce each new result politely ("Compiled with 2 errors and 1 warning"), once. */
export function CompileAnnouncement({ outcome }: { outcome: CompileOutcome | null }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!outcome) return;
    // A short delay lets screen readers notice the change of an already-present live region.
    const id = setTimeout(
      () => setMessage(announceResult(countDiagnostics(outcome.result.diagnostics))),
      50,
    );
    return () => clearTimeout(id);
  }, [outcome]);
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {message}
    </p>
  );
}
