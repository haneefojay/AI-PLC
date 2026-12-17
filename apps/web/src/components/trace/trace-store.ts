import type {
  AssertionResult,
  Provenance,
  Trace,
  TraceEvent,
  TraceSignal,
} from "@aiplc/ts-contracts";
import { useSyncExternalStore } from "react";

/**
 * A chunk of a trace as F4's live stream will send it (trace-format.md §6): new sample times and
 * the same samples for every signal, plus any events in that span.
 */
export interface TraceChunk {
  t_ms: number[];
  signals: { name: string; values: (boolean | number)[] }[];
  events?: TraceEvent[];
}

/** The signal list a live run declares before its first chunk (no values yet). */
export type TraceSignalHeader = Omit<TraceSignal, "values">;

/** What the viewer reads: columnar samples, events and, once a run is complete, its results. */
export interface TraceSnapshot {
  /** Increases on every change; components memoise on it. */
  readonly revision: number;
  readonly plantId: string;
  readonly scenario: string;
  readonly stepMs: number;
  /** Sample times in ms; grows in place as chunks arrive. */
  readonly t: readonly number[];
  readonly signals: readonly TraceSignal[];
  readonly byName: ReadonlyMap<string, TraceSignal>;
  readonly events: readonly TraceEvent[];
  /** The trace's length: `duration_ms` once complete, otherwise the newest sample plus one step. */
  readonly durationMs: number;
  /** True for a finished `trace.v1` document; false while a live run is still appending. */
  readonly complete: boolean;
  readonly assertions: readonly AssertionResult[];
  readonly outcome: Trace["outcome"] | null;
  readonly provenance: Provenance | null;
}

type Listener = () => void;

/**
 * One data interface for playback and live runs (design spec §11.5): filled once from a
 * `trace.v1` document, or appended chunk by chunk. Read it with `useTraceSnapshot`.
 */
export class TraceStore {
  private snapshot: TraceSnapshot;
  private readonly listeners = new Set<Listener>();

  private constructor(snapshot: TraceSnapshot) {
    this.snapshot = snapshot;
  }

  /** A complete trace. The document's arrays are used as they are, never copied or changed. */
  static fromTrace(trace: Trace): TraceStore {
    return new TraceStore({
      revision: 0,
      plantId: trace.plant.id,
      scenario: trace.scenario,
      stepMs: trace.step_ms,
      t: trace.t_ms,
      signals: trace.signals,
      byName: new Map(trace.signals.map((s) => [s.name, s])),
      events: trace.events,
      durationMs: trace.duration_ms,
      complete: true,
      assertions: trace.assertions,
      outcome: trace.outcome,
      provenance: trace.provenance,
    });
  }

  /** A trace with no samples: what views show before a trace has loaded. */
  static empty(): TraceStore {
    return new TraceStore({
      revision: 0,
      plantId: "",
      scenario: "",
      stepMs: 1,
      t: [],
      signals: [],
      byName: new Map(),
      events: [],
      durationMs: 0,
      complete: true,
      assertions: [],
      outcome: null,
      provenance: null,
    });
  }

  /** An empty live trace that chunks are appended to. */
  static live(options: {
    plantId: string;
    scenario: string;
    stepMs: number;
    signals: TraceSignalHeader[];
  }): TraceStore {
    const signals = options.signals.map((s) => ({ ...s, values: [] as (boolean | number)[] }));
    return new TraceStore({
      revision: 0,
      plantId: options.plantId,
      scenario: options.scenario,
      stepMs: options.stepMs,
      t: [],
      signals,
      byName: new Map(signals.map((s) => [s.name, s])),
      events: [],
      durationMs: 0,
      complete: false,
      assertions: [],
      outcome: null,
      provenance: null,
    });
  }

  getSnapshot = (): TraceSnapshot => this.snapshot;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Add samples to a live trace. Every declared signal must carry exactly one value per new sample
   * time, and times must increase, so a partial or out-of-order chunk is rejected whole.
   */
  append(chunk: TraceChunk): void {
    const s = this.snapshot;
    if (s.complete) throw new Error("A complete trace cannot be appended to.");
    const n = chunk.t_ms.length;
    const last = s.t.length ? s.t[s.t.length - 1] : -Infinity;
    for (let i = 0; i < n; i++) {
      const prev = i === 0 ? last : chunk.t_ms[i - 1];
      if (!(chunk.t_ms[i] > prev)) throw new Error("Chunk sample times must increase.");
    }
    const incoming = new Map(chunk.signals.map((c) => [c.name, c.values]));
    for (const signal of s.signals) {
      const values = incoming.get(signal.name);
      if (!values || values.length !== n) {
        throw new Error(`Chunk has no ${n} values for ${signal.name}.`);
      }
    }
    (s.t as number[]).push(...chunk.t_ms);
    for (const signal of s.signals) signal.values.push(...incoming.get(signal.name)!);
    if (chunk.events?.length) (s.events as TraceEvent[]).push(...chunk.events);
    const t = s.t;
    this.commit({ durationMs: t.length ? t[t.length - 1] + s.stepMs : 0 });
  }

  /** End a live trace with its results; it then behaves like a loaded document. */
  complete(result: {
    durationMs: number;
    assertions: AssertionResult[];
    outcome: Trace["outcome"];
    provenance: Provenance;
  }): void {
    this.commit({ ...result, complete: true });
  }

  private commit(patch: Partial<TraceSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch, revision: this.snapshot.revision + 1 };
    for (const listener of this.listeners) listener();
  }
}

/** The store's current snapshot; re-renders when chunks arrive. */
export function useTraceSnapshot(store: TraceStore): TraceSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
