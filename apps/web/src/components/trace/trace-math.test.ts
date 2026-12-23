import type { IoPoint, PlantSpec, Trace, TraceSignal } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";

import { SETTLING } from "@/components/plant/settling-fixture";

import {
  axisTicks,
  boolRuns,
  decimateMinMax,
  formatValue,
  indexAt,
  panView,
  signalContext,
  signalRange,
  toEngineering,
  viewIndices,
  zoomView,
} from "./trace-math";

const TRACE = tankNormal as Trace;
const SPEC = tankDetail.definition as PlantSpec;
const CTX = signalContext(SPEC.io, SPEC.components);
const signal = (name: string) => TRACE.signals.find((s) => s.name === name)!;

const t = [0, 50, 100, 150, 200, 250];

describe("indexAt (cursor lookup)", () => {
  it("finds the last sample at or before a time", () => {
    expect(indexAt(t, 0)).toBe(0);
    expect(indexAt(t, 49)).toBe(0);
    expect(indexAt(t, 50)).toBe(1);
    expect(indexAt(t, 149.9)).toBe(2);
  });

  it("clamps to the trace and reports an empty one", () => {
    expect(indexAt(t, -10)).toBe(0);
    expect(indexAt(t, 9999)).toBe(5);
    expect(indexAt([], 10)).toBe(-1);
  });

  it("agrees with a linear scan on a real trace", () => {
    for (const ms of [0, 1, 4999, 5000, 12_345, 32_950, 40_000]) {
      const linear = TRACE.t_ms.findLastIndex((x) => x <= ms);
      expect(indexAt(TRACE.t_ms, ms)).toBe(Math.max(0, linear));
    }
  });
});

describe("viewIndices", () => {
  it("includes one sample either side of the view", () => {
    expect(viewIndices(t, { from: 60, to: 160 })).toEqual([1, 4]);
    expect(viewIndices(t, { from: 0, to: 250 })).toEqual([0, 5]);
  });
});

describe("boolRuns (trace sampling for BOOL)", () => {
  const values = [false, false, true, false, false, false];

  it("turns samples into runs with every edge", () => {
    expect(boolRuns(t, values, { from: 0, to: 300 }, 300)).toEqual([
      { from: 0, to: 100, on: false },
      { from: 100, to: 150, on: true },
      { from: 150, to: 300, on: false },
    ]);
  });

  it("keeps a one-sample pulse however far the view is zoomed out", () => {
    const n = 12_000;
    const times = Array.from({ length: n }, (_, i) => i * 10);
    const pulse = times.map((_, i) => i === 7_777);
    const runs = boolRuns(times, pulse, { from: 0, to: n * 10 }, n * 10);
    expect(runs.filter((r) => r.on)).toEqual([{ from: 77_770, to: 77_780, on: true }]);
  });

  it("matches the edges of a real output", () => {
    const inlet = signal("INLET");
    const runs = boolRuns(
      TRACE.t_ms,
      inlet.values,
      { from: 0, to: TRACE.duration_ms },
      TRACE.duration_ms,
    );
    const edges = inlet.values.filter((v, i) => i > 0 && v !== inlet.values[i - 1]).length;
    expect(runs.length).toBe(edges + 1);
  });
});

describe("decimateMinMax (decimation)", () => {
  const n = 10_000;
  const times = Array.from({ length: n }, (_, i) => i);
  const wave = times.map(
    (i) => Math.sin(i / 50) * 10 + (i === 4321 ? 500 : 0) - (i === 8765 ? 700 : 0),
  );

  it("bounds the number of points by the width, not the trace length", () => {
    const points = decimateMinMax(times, wave, { from: 0, to: n }, 200);
    expect(points.length).toBeLessThanOrEqual(4 * 200 + 4);
    expect(points.length).toBeGreaterThan(200);
  });

  it("keeps the extremes", () => {
    const points = decimateMinMax(times, wave, { from: 0, to: n }, 100);
    const ys = points.map(([, v]) => v);
    expect(Math.max(...ys)).toBe(Math.max(...wave));
    expect(Math.min(...ys)).toBe(Math.min(...wave));
    expect(points).toContainEqual([4321, wave[4321]]);
    expect(points).toContainEqual([8765, wave[8765]]);
  });

  it("keeps points in time order", () => {
    const points = decimateMinMax(times, wave, { from: 0, to: n }, 300);
    for (let i = 1; i < points.length; i++) expect(points[i][0]).toBeGreaterThan(points[i - 1][0]);
  });

  it("returns every sample when there are few", () => {
    expect(decimateMinMax(t, [1, 2, 3, 4, 5, 6], { from: 0, to: 300 }, 100)).toHaveLength(6);
  });

  it("returns only the view's samples", () => {
    const points = decimateMinMax(times, wave, { from: 1000, to: 2000 }, 2000);
    expect(points[0][0]).toBeGreaterThanOrEqual(999);
    expect(points.at(-1)![0]).toBeLessThanOrEqual(2001);
  });
});

describe("scaling and ranges", () => {
  const level = CTX.io.get("LEVEL") as IoPoint;

  it("converts a raw register with the I/O map's scale", () => {
    expect(toEngineering(level, 5760)).toBeCloseTo(57.6);
    expect(toEngineering({ scale: null }, 42)).toBe(42);
  });

  it("draws each kind of signal over its natural range", () => {
    expect(signalRange(signal("LEVEL"), CTX)).toEqual([0, 10_000]);
    expect(signalRange(signal("T1.level_pct"), CTX)).toEqual([0, 100]);
    expect(signalRange(signal("V1.position"), CTX)).toEqual([0, 1]);
    const capacity = SPEC.components.find((c) => c.id === "T1");
    expect(signalRange(signal("T1.level_l"), CTX)).toEqual([
      0,
      capacity?.type === "tank" ? capacity.params.capacity_l : NaN,
    ]);
    const settling = signalContext(SETTLING.io, SETTLING.components);
    const litres = { ...signal("T1.level_l"), name: "T2.level_l" };
    expect(signalRange(litres, settling)).toEqual([0, 10]);
    const flow = signal("V1.flow_lps");
    expect(signalRange(flow, CTX)).toEqual([0, Math.max(...(flow.values as number[]))]);
  });

  it("never gives an empty range", () => {
    const flat: TraceSignal = {
      ...signal("P1.flow_lps"),
      name: "X.other",
      unit: null,
      values: [0, 0],
    };
    expect(signalRange(flat, CTX)).toEqual([0, 1]);
  });
});

describe("formatValue", () => {
  it("writes samples in words", () => {
    expect(formatValue(signal("INLET"), true, CTX)).toBe("TRUE");
    expect(formatValue(signal("INLET"), false, CTX)).toBe("FALSE");
    expect(formatValue(signal("LEVEL"), 5760, CTX)).toBe("5760 · 57.6 %");
    expect(formatValue(signal("HMI_LEVEL"), 57, CTX)).toBe("57 %");
    expect(formatValue(signal("T1.level_l"), 123.456, CTX)).toBe("123 L");
    expect(formatValue(signal("V1.flow_lps"), 6, CTX)).toBe("6.0 L/s");
    expect(formatValue(signal("V1.position"), 0.4, CTX)).toBe("40 % open");
    expect(formatValue(signal("INLET"), undefined, CTX)).toBe("—");
  });
});

describe("axis and view", () => {
  it("chooses round ticks for the width", () => {
    expect(axisTicks({ from: 0, to: 33_000 }, 640)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(axisTicks({ from: 4_000, to: 8_000 }, 640)).toEqual([4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8]);
    expect(axisTicks({ from: 0, to: 1000 }, 0)).toEqual([]);
  });

  it("zooms around a point and stays inside the trace", () => {
    expect(zoomView({ from: 0, to: 20_000 }, 0.5, 10_000, 20_000, 500)).toEqual({
      from: 5_000,
      to: 15_000,
    });
    expect(zoomView({ from: 0, to: 20_000 }, 0.5, 0, 20_000, 500)).toEqual({ from: 0, to: 10_000 });
    expect(zoomView({ from: 0, to: 1_000 }, 0.01, 500, 20_000, 500)).toEqual({
      from: 250,
      to: 750,
    });
    expect(zoomView({ from: 5_000, to: 15_000 }, 4, 10_000, 20_000, 500)).toEqual({
      from: 0,
      to: 20_000,
    });
  });

  it("pans without leaving the trace", () => {
    expect(panView({ from: 0, to: 5_000 }, 2_000, 20_000)).toEqual({ from: 2_000, to: 7_000 });
    expect(panView({ from: 0, to: 5_000 }, -2_000, 20_000)).toEqual({ from: 0, to: 5_000 });
    expect(panView({ from: 10_000, to: 15_000 }, 9_000, 20_000)).toEqual({
      from: 15_000,
      to: 20_000,
    });
  });
});
