import { TraceStore } from "@/components/trace/trace-store";

import { InternalsLog } from "./internals-log";
import { EMPTY_LIVE_RUN, type LiveRun, mergeEvents, parseFrame } from "./live-run";

/**
 * One run's `run-events.v1` stream (docs/specs/run-events.md, design spec §13.10).
 *
 * Connects with `after_seq` set to the last event applied, merges frames strictly by `seq`, and
 * reconnects with backoff (1, 2, 4, 8, then every 15 s) when the link drops, so a page that loses
 * its connection mid-run ends with exactly the events it would have had. `io_sample` events fill a
 * live `TraceStore` per scenario; the stored trace replaces it once the run has finished.
 *
 * No React here: `useRunEvents` subscribes to it.
 */

export type StreamConnection =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  /** Every event was received and the server closed the stream. */
  | "closed"
  /** `4404`: an unknown run, or another organisation's. */
  | "not_found"
  /** `4401`: the session expired; the expired-session flow has been started. */
  | "unauthorized"
  /** `4403` or `4422`: the server refused the connection; retrying would not help. */
  | "refused";

export interface RunStreamSnapshot {
  live: LiveRun;
  connection: StreamConnection;
  /** Live traces by scenario id, in the order the scenarios started. */
  traces: ReadonlyMap<string, TraceStore>;
  /** Scenarios whose live trace could not be drawn (the stored one is used once finished). */
  brokenTraces: ReadonlySet<string>;
  /** What the PLC holds inside, by scenario id: only for ladder programs (display only). */
  internals: ReadonlyMap<string, InternalsLog>;
}

/** The part of `WebSocket` the stream uses (replaced in tests). */
export interface SocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  close(code?: number): void;
}

export interface RunEventStreamOptions {
  runId: string;
  plantId: string;
  /** The socket URL for `after_seq`. */
  url: (afterSeq: number) => string;
  createSocket?: (url: string) => SocketLike;
  /** The run finished (`completed` applied): re-read the run and its report. */
  onCompleted?: () => void;
  onUnauthorized?: () => void;
  onPolicyRequired?: () => void;
  isOnline?: () => boolean;
}

export const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000] as const;

/**
 * Subscribers hear of changes at most this often. Opening a run replays its whole history, thousands
 * of events for a long agent run; a render for each of them would freeze the page.
 */
export const NOTIFY_MS = 50;

type Listener = () => void;

export class RunEventStream {
  private snapshot: RunStreamSnapshot = {
    live: EMPTY_LIVE_RUN,
    connection: "connecting",
    traces: new Map(),
    brokenTraces: new Set(),
    internals: new Map(),
  };
  private readonly listeners = new Set<Listener>();
  private readonly options: RunEventStreamOptions;
  private socket: SocketLike | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Running after a notification: changes until it ends are told together. */
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private untold = false;
  private attempt = 0;
  private stopped = true;
  /** Set when this client closed the socket on purpose to resume after a gap. */
  private resumeNow = false;

  constructor(options: RunEventStreamOptions) {
    this.options = options;
  }

  getSnapshot = (): RunStreamSnapshot => this.snapshot;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close(1000);
    }
  }

  /** Try again now (the browser came back online, or the engineer asked). */
  retryNow(): void {
    if (this.stopped || this.socket) return;
    const c = this.snapshot.connection;
    if (c === "reconnecting" || c === "offline") {
      this.clearTimer();
      this.connect();
    }
  }

  private connect(): void {
    const create = this.options.createSocket ?? ((url: string) => new WebSocket(url) as SocketLike);
    let socket: SocketLike;
    try {
      socket = create(this.options.url(this.snapshot.live.lastSeq));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    if (this.snapshot.connection !== "reconnecting" && this.snapshot.connection !== "offline") {
      this.set({ connection: "connecting" });
    }
    socket.onopen = () => {
      this.attempt = 0;
      this.set({ connection: "connected" });
    };
    socket.onmessage = (event) => this.receive(event.data);
    socket.onerror = () => {}; // the close event that follows carries the code
    socket.onclose = (event) => this.closed(socket, event.code);
  }

  private receive(data: unknown): void {
    const frame = parseFrame(data);
    if (frame.kind === "error" && frame.code === "policy_acceptance_required")
      this.options.onPolicyRequired?.();
    if (frame.kind !== "event") return; // the error frame is followed by its close code
    const { state, applied, gap } = mergeEvents(this.snapshot.live, [frame.event]);
    if (applied.length) this.applyToTraces(applied);
    if (state !== this.snapshot.live) this.set({ live: state });
    if (applied.some((e) => e.type === "completed")) this.options.onCompleted?.();
    if (gap) {
      // A missing seq: reconnect from the last one applied and receive exactly what was missed.
      this.resumeNow = true;
      this.socket?.close(1000);
    }
  }

  private applyToTraces(events: ReturnType<typeof mergeEvents>["applied"]): void {
    for (const event of events) {
      if (event.type === "round_started") {
        this.set({ traces: new Map(), brokenTraces: new Set(), internals: new Map() });
      } else if (event.type === "scenario_started") {
        const traces = new Map(this.snapshot.traces);
        traces.set(
          event.scenario,
          TraceStore.live({
            plantId: this.options.plantId,
            scenario: event.scenario,
            stepMs: event.step_ms,
            signals: event.signals.map((s) => ({
              name: s.name,
              kind: s.kind,
              type: s.type,
              source: s.source ?? (s.kind === "input" ? "plant" : "plc"),
              iec_location: s.iec_location ?? null,
              unit: s.unit ?? null,
              faulted: s.faulted ?? false,
              actual_signal: s.actual_signal ?? null,
            })),
          }),
        );
        const internals = new Map(this.snapshot.internals);
        internals.set(event.scenario, new InternalsLog());
        this.set({ traces, internals });
      } else if (event.type === "internal_sample") {
        this.snapshot.internals.get(event.scenario)?.append(event);
      } else if (event.type === "io_sample") {
        const store = this.snapshot.traces.get(event.scenario);
        if (!store || this.snapshot.brokenTraces.has(event.scenario)) continue;
        try {
          store.append({
            t_ms: event.t_ms,
            signals: Object.entries(event.values).map(([name, values]) => ({ name, values })),
          });
        } catch {
          const brokenTraces = new Set(this.snapshot.brokenTraces);
          brokenTraces.add(event.scenario);
          this.set({ brokenTraces });
        }
      }
    }
  }

  private closed(socket: SocketLike, code: number): void {
    if (socket !== this.socket) return;
    this.socket = null;
    if (this.stopped) return;
    if (this.snapshot.live.completed) {
      this.set({ connection: "closed" });
      return;
    }
    if (this.resumeNow) {
      this.resumeNow = false;
      this.connect();
      return;
    }
    switch (code) {
      case 4401:
        this.set({ connection: "unauthorized" });
        this.options.onUnauthorized?.();
        return;
      case 4404:
        this.set({ connection: "not_found" });
        return;
      case 4403:
      case 4422:
        this.set({ connection: "refused" });
        return;
      default:
        // 1011, an abnormal close (1006) or a 1000 before `completed`: the run continues on the
        // server; reconnect from the last event applied.
        this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    const online = this.options.isOnline?.() ?? true;
    this.set({ connection: online ? "reconnecting" : "offline" });
    if (!online) return; // retryNow() when the browser is back online
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)];
    this.attempt += 1;
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.stopped) this.connect();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(patch: Partial<RunStreamSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    if (this.quiet === null) this.notify();
    else this.untold = true;
  }

  /** The first change is told at once, the ones after it together when the quiet time ends. */
  private notify(): void {
    this.untold = false;
    this.quiet = setTimeout(() => {
      this.quiet = null;
      if (this.untold) this.notify();
    }, NOTIFY_MS);
    for (const listener of this.listeners) listener();
  }
}

/** The socket URL on the page's own origin (the `/api` rewrite proxies WebSocket upgrades). */
export function runEventsUrl(runId: string, afterSeq: number, location: Location): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/api/v1/runs/${encodeURIComponent(runId)}/events?after_seq=${afterSeq}`;
}
