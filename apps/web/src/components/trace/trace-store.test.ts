import type { Trace } from "@aiplc/ts-contracts";
import { describe, expect, it, vi } from "vitest";

import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";

import { TraceStore, type TraceSignalHeader } from "./trace-store";

const TRACE = tankNormal as Trace;

const HEADERS: TraceSignalHeader[] = [
  {
    name: "START_PB",
    kind: "input",
    type: "BOOL",
    source: "operator",
    iec_location: "%IX0.0",
    unit: null,
    faulted: false,
  },
  {
    name: "T1.level_pct",
    kind: "state",
    type: "REAL",
    source: "plant",
    iec_location: null,
    unit: "%",
    faulted: false,
  },
];

function live() {
  return TraceStore.live({
    plantId: "tank-fill-drain",
    scenario: "normal",
    stepMs: 50,
    signals: HEADERS,
  });
}

describe("TraceStore.fromTrace", () => {
  it("reads a trace.v1 document without copying its columns", () => {
    const s = TraceStore.fromTrace(TRACE).getSnapshot();
    expect(s.complete).toBe(true);
    expect(s.t).toBe(TRACE.t_ms);
    expect(s.signals).toBe(TRACE.signals);
    expect(s.byName.get("LEVEL")).toBe(TRACE.signals.find((x) => x.name === "LEVEL"));
    expect(s.durationMs).toBe(TRACE.duration_ms);
    expect(s.outcome).toBe("passed");
    expect(s.provenance).toEqual(TRACE.provenance);
  });

  it("refuses appends to a complete trace", () => {
    const store = TraceStore.fromTrace(TRACE);
    expect(() => store.append({ t_ms: [99_999], signals: [] })).toThrow(/complete/);
  });
});

describe("TraceStore.live (streamed data for F4)", () => {
  it("starts empty and grows chunk by chunk", () => {
    const store = live();
    expect(store.getSnapshot().t).toEqual([]);
    expect(store.getSnapshot().complete).toBe(false);

    store.append({
      t_ms: [0, 50],
      signals: [
        { name: "START_PB", values: [false, true] },
        { name: "T1.level_pct", values: [0, 0.5] },
      ],
    });
    store.append({
      t_ms: [100],
      signals: [
        { name: "START_PB", values: [false] },
        { name: "T1.level_pct", values: [1] },
      ],
      events: [{ t_ms: 50, type: "action", signal: "START_PB", value: true }],
    });

    const s = store.getSnapshot();
    expect(s.t).toEqual([0, 50, 100]);
    expect(s.byName.get("START_PB")!.values).toEqual([false, true, false]);
    expect(s.byName.get("T1.level_pct")!.values).toEqual([0, 0.5, 1]);
    expect(s.events).toHaveLength(1);
    expect(s.durationMs).toBe(150);
    expect(s.revision).toBe(2);
  });

  it("notifies subscribers with a new snapshot on every change", () => {
    const store = live();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const before = store.getSnapshot();
    store.append({
      t_ms: [0],
      signals: [
        { name: "START_PB", values: [false] },
        { name: "T1.level_pct", values: [0] },
      ],
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).not.toBe(before);
    unsubscribe();
    store.append({
      t_ms: [50],
      signals: [
        { name: "START_PB", values: [false] },
        { name: "T1.level_pct", values: [0] },
      ],
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("rejects a chunk missing a signal, with the wrong length, or going back in time", () => {
    const store = live();
    expect(() =>
      store.append({ t_ms: [0], signals: [{ name: "START_PB", values: [false] }] }),
    ).toThrow(/T1.level_pct/);
    expect(() =>
      store.append({
        t_ms: [0, 50],
        signals: [
          { name: "START_PB", values: [false] },
          { name: "T1.level_pct", values: [0, 1] },
        ],
      }),
    ).toThrow(/START_PB/);
    store.append({
      t_ms: [100],
      signals: [
        { name: "START_PB", values: [false] },
        { name: "T1.level_pct", values: [0] },
      ],
    });
    expect(() =>
      store.append({
        t_ms: [100],
        signals: [
          { name: "START_PB", values: [true] },
          { name: "T1.level_pct", values: [1] },
        ],
      }),
    ).toThrow(/increase/);
    // Nothing from a rejected chunk was kept.
    expect(store.getSnapshot().t).toEqual([100]);
    expect(store.getSnapshot().byName.get("START_PB")!.values).toEqual([false]);
  });

  it("ends with the run's results", () => {
    const store = live();
    store.append({
      t_ms: [0],
      signals: [
        { name: "START_PB", values: [false] },
        { name: "T1.level_pct", values: [0] },
      ],
    });
    store.complete({
      durationMs: 50,
      assertions: TRACE.assertions,
      outcome: "passed",
      provenance: TRACE.provenance,
    });
    const s = store.getSnapshot();
    expect(s.complete).toBe(true);
    expect(s.assertions).toBe(TRACE.assertions);
    expect(() => store.append({ t_ms: [50], signals: [] })).toThrow(/complete/);
  });
});

describe("TraceStore.empty", () => {
  it("has no samples and is complete", () => {
    const s = TraceStore.empty().getSnapshot();
    expect(s.t).toEqual([]);
    expect(s.signals).toEqual([]);
    expect(s.complete).toBe(true);
  });
});
