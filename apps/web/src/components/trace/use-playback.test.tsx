import type { Trace } from "@aiplc/ts-contracts";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";

import { TraceStore, useTraceSnapshot } from "./trace-store";
import { usePlayback, type Clock } from "./use-playback";

const TRACE = tankNormal as Trace;
const LAST = TRACE.t_ms[TRACE.t_ms.length - 1];

/** A clock driven by the test: `tick(ms)` advances time and runs the pending frame. */
function fakeClock() {
  let now = 0;
  let pending: (() => void) | null = null;
  const clock: Clock = {
    now: () => now,
    request: (cb) => {
      pending = cb;
      return 1;
    },
    cancel: () => {
      pending = null;
    },
  };
  const tick = (ms: number) =>
    act(() => {
      now += ms;
      const cb = pending;
      pending = null;
      cb?.();
    });
  return { clock, tick };
}

function setup(store = TraceStore.fromTrace(TRACE)) {
  const { clock, tick } = fakeClock();
  const hook = renderHook(() => usePlayback(useTraceSnapshot(store), { clock }));
  return { ...hook, tick, store };
}

describe("usePlayback", () => {
  it("starts paused at the first sample", () => {
    const { result } = setup();
    expect(result.current.playing).toBe(false);
    expect(result.current.cursorMs).toBe(0);
    expect(result.current.following).toBe(false);
  });

  it("moves the cursor at the chosen speed and lands on sample times", () => {
    const { result, tick } = setup();
    act(() => result.current.play());
    tick(0);
    tick(1000);
    expect(result.current.cursorMs).toBe(1000);
    act(() => result.current.setSpeed(4));
    tick(260);
    expect(result.current.cursorMs).toBe(2000); // 1000 + 4 × 260 = 2040 → sample at 2000
    act(() => result.current.pause());
    tick(1000);
    expect(result.current.cursorMs).toBe(2000);
  });

  it("stops at the end and plays again from the start", () => {
    const { result, tick } = setup();
    act(() => result.current.seek(LAST - 100));
    act(() => result.current.play());
    tick(0);
    tick(500);
    expect(result.current.cursorMs).toBe(LAST);
    expect(result.current.playing).toBe(false);
    act(() => result.current.play());
    expect(result.current.cursorMs).toBe(0);
  });

  it("pauses when the cursor is moved by hand", () => {
    const { result, tick } = setup();
    act(() => result.current.play());
    tick(0);
    act(() => result.current.seek(5025));
    expect(result.current.playing).toBe(false);
    expect(result.current.cursorMs).toBe(5000);
    act(() => result.current.stepSamples(3));
    expect(result.current.cursorMs).toBe(5150);
    act(() => result.current.stepSamples(-1000));
    expect(result.current.cursorMs).toBe(0);
    act(() => result.current.seek(1e9));
    expect(result.current.cursorMs).toBe(LAST);
  });

  it("follows the newest sample of a live trace until moved", () => {
    const store = TraceStore.live({
      plantId: "p",
      scenario: "s",
      stepMs: 50,
      signals: [
        {
          name: "A",
          kind: "input",
          type: "BOOL",
          source: "operator",
          iec_location: "%IX0.0",
          unit: null,
          faulted: false,
        },
      ],
    });
    const { result } = setup(store);
    expect(result.current.following).toBe(true);
    act(() =>
      store.append({ t_ms: [0, 50, 100], signals: [{ name: "A", values: [false, true, false] }] }),
    );
    expect(result.current.cursorMs).toBe(100);
    act(() => result.current.seek(50));
    expect(result.current.following).toBe(false);
    act(() => store.append({ t_ms: [150], signals: [{ name: "A", values: [true] }] }));
    expect(result.current.cursorMs).toBe(50);
    act(() => result.current.follow());
    expect(result.current.cursorMs).toBe(150);
  });
});
