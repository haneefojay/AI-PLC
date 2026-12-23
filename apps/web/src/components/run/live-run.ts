import type { RunEvent, RunEventOf, RunStatus } from "@aiplc/ts-contracts";

/**
 * The live view of one run, built from `run-events.v1` frames (docs/specs/run-events.md).
 *
 * Presentation only: the outcome and the report always come from the API once the run has
 * finished. Events are applied strictly in `seq` order: a repeat (`seq` already applied) is
 * dropped, and a gap (`seq` jumps) stops merging so the connection can reconnect from the last
 * applied `seq` and receive exactly what it missed.
 */

export type ScenarioState = "pending" | "running" | "passed" | "failed";

export interface LiveScenario {
  id: string;
  index: number;
  total: number;
  faults: string[];
  durationMs: number;
  stepMs: number;
  signals: RunEventOf<"scenario_started">["signals"];
  state: ScenarioState;
}

export interface LiveLogLine {
  seq: number;
  ts: string;
  kind: "log" | "stage" | "scenario";
  level: "info" | "warning" | "error";
  message: string;
}

/** The agent's current step, from `tool_call` and `tool_result` events. */
export interface AgentActivity {
  round: number;
  tool: string;
}

export type LiveAssertion = RunEventOf<"assertion_result">;

export interface LiveRun {
  /** The highest `seq` applied; reconnect with `after_seq` set to it. */
  lastSeq: number;
  /** Null for manual runs and before the first round event. */
  round: number | null;
  activity: AgentActivity | null;
  /** Programs written so far: a change means a round to read again. */
  programs: number;
  status: RunStatus | null;
  failureCategory: RunEventOf<"completed">["failure_category"];
  completed: boolean;
  /** Scenarios in the order they started. */
  scenarios: LiveScenario[];
  /** Keyed by `${scenario}\u0000${assertion id}`. */
  assertions: Map<string, LiveAssertion>;
  log: LiveLogLine[];
}

export const EMPTY_LIVE_RUN: LiveRun = {
  lastSeq: 0,
  round: null,
  activity: null,
  programs: 0,
  status: null,
  failureCategory: null,
  completed: false,
  scenarios: [],
  assertions: new Map(),
  log: [],
};

export function assertionKey(scenario: string, id: string): string {
  return `${scenario}\u0000${id}`;
}

const STAGE_WORDS: Record<RunStatus, string> = {
  queued: "Queued",
  compiling: "Compiling",
  simulating: "Simulating",
  evaluating: "Evaluating",
  passed: "Passed",
  failed: "Failed",
  cancelled: "Cancelled",
  timed_out: "Timed out",
  error: "Could not verify",
};

export function stageWord(status: RunStatus): string {
  return STAGE_WORDS[status];
}

/**
 * An event of a type this client does not know (run-events.md section 4 allows new types).
 * It still occupies its `seq`, so it advances the sequence without being applied.
 */
export interface UnknownEvent {
  type: "unknown";
  seq: number;
}

export type IncomingEvent = RunEvent | UnknownEvent;

export interface MergeResult {
  state: LiveRun;
  /** Events applied, in order (the hook forwards the sample ones to the live traces). */
  applied: RunEvent[];
  /** True when an event skipped a `seq`: stop and reconnect from `state.lastSeq`. */
  gap: boolean;
}

/** Apply frames in order; never mutates `state`. */
export function mergeEvents(state: LiveRun, events: readonly IncomingEvent[]): MergeResult {
  let next = state;
  const applied: RunEvent[] = [];
  for (const event of events) {
    if (event.seq <= next.lastSeq) continue; // a repeat after reconnecting
    if (event.seq !== next.lastSeq + 1) return { state: next, applied, gap: true };
    if (event.type === "unknown") {
      next = { ...next, lastSeq: event.seq };
      continue;
    }
    next = apply(next, event);
    applied.push(event);
  }
  return { state: next, applied, gap: false };
}

function agentLog(state: LiveRun, event: RunEvent, message: string): LiveLogLine[] {
  return [...state.log, { seq: event.seq, ts: event.ts, kind: "stage", level: "info", message }];
}

function apply(state: LiveRun, event: RunEvent): LiveRun {
  const base = { ...state, lastSeq: event.seq };
  switch (event.type) {
    case "round_started":
      return {
        ...base,
        round: event.round,
        activity: null,
        scenarios: [],
        assertions: new Map(),
        log: agentLog(state, event, `Round ${event.round}`),
      };
    case "tool_call":
      return {
        ...base,
        activity: { round: event.round, tool: event.tool },
        log: agentLog(state, event, `Agent: ${event.tool}`),
      };
    case "tool_result":
      return base; // the next step says more than "done"
    case "program_updated":
      return {
        ...base,
        programs: state.programs + 1,
        log: agentLog(state, event, `Round ${event.round}: program written`),
      };
    case "stage_changed":
      return {
        ...base,
        status: event.status,
        log: [
          ...state.log,
          {
            seq: event.seq,
            ts: event.ts,
            kind: "stage",
            level: "info",
            message: stageWord(event.status),
          },
        ],
      };
    case "log":
      return {
        ...base,
        log: [
          ...state.log,
          { seq: event.seq, ts: event.ts, kind: "log", level: event.level, message: event.message },
        ],
      };
    case "scenario_started": {
      const scenario: LiveScenario = {
        id: event.scenario,
        index: event.index,
        total: event.total,
        faults: event.faults,
        durationMs: event.duration_ms,
        stepMs: event.step_ms,
        signals: event.signals,
        state: "running",
      };
      return {
        ...base,
        scenarios: [...state.scenarios.filter((s) => s.id !== event.scenario), scenario],
        log: [
          ...state.log,
          {
            seq: event.seq,
            ts: event.ts,
            kind: "scenario",
            level: "info",
            message: `Scenario ${event.index + 1} of ${event.total}: ${event.scenario}`,
          },
        ],
      };
    }
    case "assertion_result": {
      const assertions = new Map(state.assertions);
      assertions.set(assertionKey(event.scenario, event.id), event);
      return { ...base, assertions };
    }
    case "scenario_finished":
      return {
        ...base,
        scenarios: state.scenarios.map((s) =>
          s.id === event.scenario ? { ...s, state: event.outcome } : s,
        ),
        log: [
          ...state.log,
          {
            seq: event.seq,
            ts: event.ts,
            kind: "scenario",
            level: event.outcome === "failed" ? "error" : "info",
            message: `${event.scenario} ${event.outcome}`,
          },
        ],
      };
    case "completed":
      return {
        ...base,
        status: event.status,
        failureCategory: event.failure_category,
        completed: true,
      };
    case "io_sample":
    case "internal_sample":
      return base; // drawn by the live trace stores, not kept here
  }
}

/** One frame off the socket: a run event, the connection-level error frame, or neither. */
export type Frame =
  | { kind: "event"; event: IncomingEvent }
  | { kind: "error"; code: string; message: string }
  | { kind: "ignored" };

const KNOWN: ReadonlySet<string> = new Set([
  "round_started",
  "tool_call",
  "tool_result",
  "program_updated",
  "stage_changed",
  "log",
  "scenario_started",
  "io_sample",
  "internal_sample",
  "assertion_result",
  "scenario_finished",
  "completed",
]);

/** Parse a text frame. An unknown event type becomes an `UnknownEvent` that keeps `seq` whole. */
export function parseFrame(data: unknown): Frame {
  if (typeof data !== "string") return { kind: "ignored" };
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return { kind: "ignored" };
  }
  if (typeof value !== "object" || value === null) return { kind: "ignored" };
  const record = value as Record<string, unknown>;
  if (record.type === "error" && typeof record.error === "object" && record.error !== null) {
    const error = record.error as Record<string, unknown>;
    return {
      kind: "error",
      code: String(error.code ?? "internal_error"),
      message: String(error.message ?? ""),
    };
  }
  if (typeof record.seq !== "number" || !Number.isInteger(record.seq) || record.seq < 1) {
    return { kind: "ignored" };
  }
  if (typeof record.type !== "string") return { kind: "ignored" };
  if (!KNOWN.has(record.type))
    return { kind: "event", event: { type: "unknown", seq: record.seq } };
  return { kind: "event", event: record as unknown as RunEvent };
}
