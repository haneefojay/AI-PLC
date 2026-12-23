import type { RunEvent } from "@aiplc/ts-contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_LIVE_RUN, mergeEvents, parseFrame } from "./live-run";
import {
  BACKOFF_MS,
  NOTIFY_MS,
  RunEventStream,
  runEventsUrl,
  type SocketLike,
} from "./run-event-stream";

const TS = "2026-12-18T10:00:00Z";

/** A run event before it has a seq (Omit distributed over the union). */
type Unnumbered = RunEvent extends infer E ? (E extends RunEvent ? Omit<E, "seq"> : never) : never;

/** The events of a short one-scenario run, seq 1…n. */
function script(): RunEvent[] {
  const events: Unnumbered[] = [
    { type: "stage_changed", ts: TS, status: "compiling" },
    { type: "stage_changed", ts: TS, status: "simulating" },
    {
      type: "scenario_started",
      ts: TS,
      scenario: "normal",
      index: 0,
      total: 1,
      faults: [],
      duration_ms: 200,
      step_ms: 100,
      signals: [
        { name: "start", kind: "input", type: "BOOL", source: "operator", iec_location: "%IX0.0" },
        { name: "motor", kind: "output", type: "BOOL" },
      ],
    },
    {
      type: "io_sample",
      ts: TS,
      scenario: "normal",
      t_ms: [0, 100],
      values: { start: [false, true], motor: [false, true] },
    },
    { type: "stage_changed", ts: TS, status: "evaluating" },
    {
      type: "assertion_result",
      ts: TS,
      scenario: "normal",
      id: "motor-follows-start",
      fixed: false,
      status: "passed",
      checks: 2,
      failures: [],
    },
    { type: "scenario_finished", ts: TS, scenario: "normal", outcome: "passed" },
    { type: "completed", ts: TS, status: "passed", failure_category: null },
  ];
  return events.map((e, i) => ({ ...e, seq: i + 1 }) as RunEvent);
}

function agentScript(): RunEvent[] {
  const events: Unnumbered[] = [];
  for (const round of [1, 2]) {
    events.push(
      { type: "round_started", ts: TS, round },
      { type: "tool_call", ts: TS, round, tool: "verify" },
      { type: "program_updated", ts: TS, round, program_id: `program-${round}` },
      ...script().slice(0, -1),
      { type: "tool_result", ts: TS, round, tool: "verify" },
    );
  }
  events.push({ type: "completed", ts: TS, status: "passed", failure_category: null });
  return events.map((event, index) => ({ ...event, seq: index + 1 }));
}

describe("mergeEvents", () => {
  it("clears earlier evidence between agent rounds without losing sequence", () => {
    const events = script().slice(0, -1);
    const seq = events.length + 1;
    const { state, gap } = mergeEvents(EMPTY_LIVE_RUN, [
      ...events,
      { type: "round_started", ts: TS, seq, round: 2 },
    ]);
    expect(gap).toBe(false);
    expect(state.lastSeq).toBe(seq);
    expect(state.assertions.size).toBe(0);
    expect(state.scenarios).toEqual([]);
  });

  it("applies events in seq order and builds the live view", () => {
    const { state, applied, gap } = mergeEvents(EMPTY_LIVE_RUN, script());
    expect(gap).toBe(false);
    expect(applied).toHaveLength(8);
    expect(state).toMatchObject({
      lastSeq: 8,
      status: "passed",
      completed: true,
      failureCategory: null,
    });
    expect(state.scenarios).toEqual([expect.objectContaining({ id: "normal", state: "passed" })]);
    expect([...state.assertions.values()].map((a) => a.id)).toEqual(["motor-follows-start"]);
    expect(state.log.map((l) => l.message)).toContain("Scenario 1 of 1: normal");
  });

  it("drops repeats after a reconnect, so replay never doubles anything", () => {
    const events = script();
    const first = mergeEvents(EMPTY_LIVE_RUN, events.slice(0, 5));
    const again = mergeEvents(first.state, events); // the server replays from after_seq
    expect(again.applied.map((e) => e.seq)).toEqual([6, 7, 8]);
    const once = mergeEvents(EMPTY_LIVE_RUN, events);
    expect(again.state.log).toEqual(once.state.log);
  });

  it("stops at a gap without applying past it", () => {
    const events = script();
    const { state, applied, gap } = mergeEvents(EMPTY_LIVE_RUN, [events[0], events[2]]);
    expect(gap).toBe(true);
    expect(applied.map((e) => e.seq)).toEqual([1]);
    expect(state.lastSeq).toBe(1);
  });

  it("advances past an unknown event type without applying it", () => {
    const frame = parseFrame(JSON.stringify({ type: "plant_note", seq: 1, ts: TS }));
    expect(frame).toEqual({ kind: "event", event: { type: "unknown", seq: 1 } });
    if (frame.kind !== "event") throw new Error();
    const { state, applied } = mergeEvents(EMPTY_LIVE_RUN, [
      frame.event,
      { ...script()[0], seq: 2 },
    ]);
    expect(applied.map((e) => e.type)).toEqual(["stage_changed"]);
    expect(state.lastSeq).toBe(2);
  });

  it("parses the connection error frame and ignores junk", () => {
    expect(
      parseFrame(JSON.stringify({ type: "error", error: { code: "not_found", message: "No." } })),
    ).toEqual({ kind: "error", code: "not_found", message: "No." });
    expect(parseFrame("not json")).toEqual({ kind: "ignored" });
    expect(parseFrame(JSON.stringify({ type: "log", seq: 0 }))).toEqual({ kind: "ignored" });
    expect(parseFrame(new ArrayBuffer(2))).toEqual({ kind: "ignored" });
  });
});

class FakeSocket implements SocketLike {
  onopen: SocketLike["onopen"] = null;
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  closedWith: number | null = null;
  constructor(readonly url: string) {}
  open() {
    this.onopen?.({});
  }
  send(event: RunEvent) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  serverClose(code: number) {
    this.onclose?.({ code });
  }
  close(code?: number) {
    this.closedWith = code ?? 1005;
    queueMicrotask(() => this.onclose?.({ code: code ?? 1005 }));
  }
}

let sockets: FakeSocket[];
let online: boolean;

function stream(overrides: Partial<ConstructorParameters<typeof RunEventStream>[0]> = {}) {
  return new RunEventStream({
    runId: "run-1",
    plantId: "motor-start-stop",
    url: (after) => `ws://test/api/v1/runs/run-1/events?after_seq=${after}`,
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    isOnline: () => online,
    ...overrides,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  online = true;
});

afterEach(() => vi.useRealTimers());

describe("RunEventStream", () => {
  for (const [name, events] of [
    ["manual", script()],
    ["two-round agent", agentScript()],
  ] as const) {
    it(`resumes a ${name} run at every boundary with repeated events`, () => {
      function play(cut?: number) {
        const onCompleted = vi.fn();
        const s = stream({ onCompleted });
        s.start();
        let socket = sockets[sockets.length - 1];
        socket.open();
        if (cut !== undefined) {
          for (const event of events.slice(0, cut)) socket.send(event);
          socket.serverClose(1006);
          vi.advanceTimersByTime(BACKOFF_MS[0]);
          if (cut < events.length) {
            socket = sockets[sockets.length - 1];
            expect(socket.url.endsWith(`after_seq=${cut}`)).toBe(true);
            socket.open();
            for (const event of events.slice(Math.max(0, cut - 1))) {
              socket.send(event);
              socket.send(event);
            }
          }
        } else {
          for (const event of events) socket.send(event);
        }
        socket.serverClose(1000);
        expect(onCompleted).toHaveBeenCalledTimes(1);
        const { live, traces, brokenTraces } = s.getSnapshot();
        return {
          live,
          traces: Array.from(traces, ([id, store]) => [id, store.getSnapshot()]),
          brokenTraces,
        };
      }
      const once = play();
      expect(once.live.lastSeq).toBe(events.length);
      for (let cut = 0; cut <= events.length; cut++) {
        expect(play(cut), `after seq ${cut}`).toEqual(once);
      }
    });
  }

  it("applies a replayed history at once and tells subscribers in batches", () => {
    const s = stream();
    const told = vi.fn();
    s.start();
    sockets[0].open();
    vi.advanceTimersByTime(NOTIFY_MS * 2);
    s.subscribe(told);
    for (const event of agentScript()) sockets[0].send(event);
    // Nothing waits to be applied; the first change is told at once and the rest together.
    expect(s.getSnapshot().live.completed).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(NOTIFY_MS);
    expect(told).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(NOTIFY_MS * 5);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it("drops traces and drawing errors at a round boundary, keeping the log and sequence", () => {
    const s = stream();
    s.start();
    const socket = sockets[0];
    socket.open();
    const events = agentScript();
    const boundary = events.findIndex(
      (event) => event.type === "round_started" && event.round === 2,
    );
    for (const event of events.slice(0, boundary)) {
      socket.send(event.type === "io_sample" ? { ...event, values: { start: [true] } } : event);
    }
    const before = s.getSnapshot();
    expect(before.traces.has("normal")).toBe(true);
    expect(before.brokenTraces.has("normal")).toBe(true);
    socket.send(events[boundary]);
    const next = s.getSnapshot();
    expect(next.traces.size).toBe(0);
    expect(next.brokenTraces.size).toBe(0);
    expect(next.live.log.slice(0, -1)).toEqual(before.live.log);
    expect(next.live.log.at(-1)?.message).toBe("Round 2");
    expect(next.live.lastSeq).toBe(before.live.lastSeq + 1);
    for (const event of events.slice(boundary + 1)) socket.send(event);
    expect(s.getSnapshot().traces.get("normal")?.getSnapshot().byName.get("motor")?.values).toEqual(
      [false, true],
    );
  });

  it("keeps the internal values of a ladder run beside its trace", () => {
    const s = stream();
    s.start();
    sockets[0].open();
    const events = script();
    const started = events.findIndex((event) => event.type === "scenario_started");
    for (const event of events.slice(0, started + 1)) sockets[0].send(event);
    const log = s.getSnapshot().internals.get("normal");
    const at = { ts: TS, seq: events[started].seq + 1 };
    const values = { "T1.Q": [false, true], "T1.ET": [0, 100] };
    sockets[0].send({ ...at, type: "internal_sample", scenario: "normal", t_ms: [4, 104], values });
    expect(log?.getSnapshot().t).toEqual([4, 104]);
    expect(log?.getSnapshot().columns.get("T1.ET")).toEqual([0, 100]);
    expect(s.getSnapshot().live.lastSeq).toBe(at.seq);
  });

  it("receives a run end to end and reports completion once", () => {
    const onCompleted = vi.fn();
    const s = stream({ onCompleted });
    s.start();
    expect(sockets[0].url).toMatch(/after_seq=0$/);
    sockets[0].open();
    expect(s.getSnapshot().connection).toBe("connected");
    for (const event of script()) sockets[0].send(event);
    sockets[0].serverClose(1000);

    const snap = s.getSnapshot();
    expect(snap.connection).toBe("closed");
    expect(snap.live.status).toBe("passed");
    expect(onCompleted).toHaveBeenCalledTimes(1);
    const trace = snap.traces.get("normal")!.getSnapshot();
    expect(trace.t).toEqual([0, 100]);
    expect(trace.byName.get("motor")?.values).toEqual([false, true]);
    expect(trace.byName.get("start")).toMatchObject({ source: "operator", iec_location: "%IX0.0" });
  });

  it("reconnects from the last seq with backoff, and ends equal to an unbroken stream", () => {
    const events = script();
    const s = stream();
    s.start();
    sockets[0].open();
    for (const event of events.slice(0, 4)) sockets[0].send(event);
    sockets[0].serverClose(1006);
    expect(s.getSnapshot().connection).toBe("reconnecting");

    vi.advanceTimersByTime(BACKOFF_MS[0] - 1);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets[1].url).toMatch(/after_seq=4$/);
    sockets[1].serverClose(1011); // fails again: the wait doubles
    vi.advanceTimersByTime(BACKOFF_MS[1]);
    expect(sockets[2].url).toMatch(/after_seq=4$/);
    sockets[2].open();
    // The server replays from after_seq; an overlapping repeat is dropped anyway.
    for (const event of events.slice(3)) sockets[2].send(event);

    const unbroken = stream();
    unbroken.start();
    for (const event of events) sockets.at(-1)!.send(event);

    expect(s.getSnapshot().live.log).toEqual(unbroken.getSnapshot().live.log);
    expect(s.getSnapshot().traces.get("normal")!.getSnapshot().t).toEqual([0, 100]);
  });

  it("caps the backoff at 15 seconds", () => {
    const s = stream();
    s.start();
    for (let i = 0; i < 7; i++) {
      sockets.at(-1)!.serverClose(1006);
      const expected = BACKOFF_MS[Math.min(i, BACKOFF_MS.length - 1)];
      vi.advanceTimersByTime(expected - 1);
      expect(sockets).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(i + 2);
    }
    expect(BACKOFF_MS.at(-1)).toBe(15000);
  });

  it("resumes at once after a gap in seq", async () => {
    const events = script();
    const s = stream();
    s.start();
    sockets[0].open();
    sockets[0].send(events[0]);
    sockets[0].send(events[2]); // seq 2 missing
    expect(sockets[0].closedWith).toBe(1000);
    await Promise.resolve();
    expect(sockets[1].url).toMatch(/after_seq=1$/);
    expect(s.getSnapshot().live.lastSeq).toBe(1);
  });

  it("waits for the browser to come back online", () => {
    const s = stream();
    s.start();
    sockets[0].open();
    online = false;
    sockets[0].serverClose(1006);
    expect(s.getSnapshot().connection).toBe("offline");
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    online = true;
    s.retryNow();
    expect(sockets).toHaveLength(2);
  });

  it("stops on not found, refused and expired sessions", () => {
    const onUnauthorized = vi.fn();
    for (const [code, connection] of [
      [4404, "not_found"],
      [4403, "refused"],
      [4422, "refused"],
      [4401, "unauthorized"],
    ] as const) {
      sockets = [];
      const s = stream({ onUnauthorized });
      s.start();
      sockets[0].serverClose(code);
      expect(s.getSnapshot().connection).toBe(connection);
      vi.advanceTimersByTime(60_000);
      expect(sockets).toHaveLength(1);
    }
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("stops cleanly and ignores the socket afterwards", () => {
    const s = stream();
    s.start();
    s.stop();
    expect(sockets[0].closedWith).toBe(1000);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  it("builds the socket URL on the page's origin", () => {
    expect(runEventsUrl("abc", 7, { protocol: "https:", host: "app.example" } as Location)).toBe(
      "wss://app.example/api/v1/runs/abc/events?after_seq=7",
    );
    expect(runEventsUrl("abc", 0, { protocol: "http:", host: "localhost:3000" } as Location)).toBe(
      "ws://localhost:3000/api/v1/runs/abc/events?after_seq=0",
    );
  });
});
