import type { PlantSpec, Trace, TraceSignal } from "@aiplc/ts-contracts";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";
import tankStuck from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

import { SETTLING, settlingTrace } from "@/components/plant/settling-fixture";
import { TooltipProvider } from "@/components/ui/tooltip";

import { PlaybackControls } from "./playback-controls";
import { signalContext } from "./trace-math";
import { TraceStore, useTraceSnapshot } from "./trace-store";
import { TraceViewer, VIRTUALISE_AFTER } from "./trace-viewer";
import { usePlayback, type Clock } from "./use-playback";

const SPEC = tankDetail.definition as PlantSpec;
const CONTEXT = signalContext(SPEC.io, SPEC.components);
const PLOT_WIDTH = 1000;

// Give measured elements a width, as the browser would.
class SizedResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() {
    this.callback(
      [{ contentRect: { width: PLOT_WIDTH, height: 400 } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}
beforeEach(() => vi.stubGlobal("ResizeObserver", SizedResizeObserver));
afterEach(() => vi.unstubAllGlobals());

const stillClock: Clock = { now: () => 0, request: () => 0, cancel: () => {} };

function Harness({ store, context = CONTEXT }: { store: TraceStore; context?: typeof CONTEXT }) {
  const snapshot = useTraceSnapshot(store);
  const playback = usePlayback(snapshot, { clock: stillClock });
  return (
    <TooltipProvider>
      <PlaybackControls playback={playback} snapshot={snapshot} />
      <TraceViewer snapshot={snapshot} playback={playback} context={context} />
    </TooltipProvider>
  );
}

function show(trace: Trace | TraceStore) {
  const store = trace instanceof TraceStore ? trace : TraceStore.fromTrace(trace);
  render(<Harness store={store} />);
  return { store, plot: screen.getByRole("group", { name: /^Trace plot/ }) };
}

const row = (name: string) => document.querySelector(`[data-signal="${CSS.escape(name)}"]`)!;
const value = (name: string) => row(name).querySelector('[data-part="value"]')!.textContent;
const time = () => document.querySelector('[data-part="time"]')!.textContent;

describe("TraceViewer", () => {
  it("draws a row for every signal, grouped, with its value at the cursor", () => {
    const trace = tankNormal as Trace;
    show(trace);
    for (const s of trace.signals) expect(row(s.name)).not.toBeNull();
    expect(screen.getByText("Inputs and outputs")).toBeInTheDocument();
    expect(screen.getByText("Plant state")).toBeInTheDocument();
    expect(value("START_PB")).toBe("value FALSE");
    expect(value("LEVEL")).toMatch(/^value \d+, \d+\.\d %$/);
  });

  it("lets the keyboard reach the list of signals to scroll it", () => {
    show(tankNormal as Trace);
    expect(screen.getByRole("group", { name: "Signals" })).toHaveAttribute("tabindex", "0");
  });

  it("draws BOOL as steps, outputs energised, and analog as lines", () => {
    show(tankNormal as Trace);
    const inlet = row("INLET");
    expect(inlet.querySelector('[data-part="energised"]')!.getAttribute("d")).toMatch(
      /^M[\d.]+ 5 H/,
    );
    expect(inlet.querySelectorAll("rect.fill-energised-surface").length).toBeGreaterThan(0);
    expect(row("START_PB").querySelector('[data-part="energised"]')).toBeNull();
    const line = row("T1.level_pct").querySelector("path")!.getAttribute("d")!;
    expect(line.split("L").length).toBeGreaterThan(10);
  });

  it("marks a faulted signal and draws what it should have read, in words too", () => {
    show(tankStuck as Trace);
    expect(
      within(row("LS_HIGH") as HTMLElement).getByRole("img", { name: "Fault injected" }),
    ).toBeInTheDocument();
    expect(row("LS_HIGH").querySelector('[data-part="ghost"]')).not.toBeNull();
    expect(row("LS_LOW").querySelector('[data-part="ghost"]')).toBeNull();
    expect(screen.getByText("should have read")).toBeInTheDocument();
    expect(row("LS_HIGH").textContent).toContain(
      "Fault injected. Dashed line: what it should have read, LSH.active, FALSE.",
    );
    expect(screen.getByText("stuck-high-switch")).toBeInTheDocument();
  });

  it("has no ghost legend when nothing names an actual signal", () => {
    show(tankNormal as Trace);
    expect(screen.queryByText("should have read")).toBeNull();
    expect(screen.getByText("none in this scenario")).toBeInTheDocument();
  });

  it("marks operator actions", () => {
    show(tankNormal as Trace);
    const actions = document.querySelectorAll('[data-part="action"]');
    expect([...actions].map((a) => a.textContent)).toEqual(["START_PB", "STOP_PB"]);
  });

  it("marks a normally closed press once, not its release", () => {
    const action = (t_ms: number, value: boolean) =>
      ({ t_ms, type: "action", signal: "STOP_PB", value }) as const;
    const trace = settlingTrace({}, [
      action(3000, false),
      action(3500, true),
      action(8000, false),
      action(8500, true),
    ]);
    const context = signalContext(SETTLING.io, SETTLING.components);
    render(<Harness store={TraceStore.fromTrace(trace)} context={context} />);
    const actions = document.querySelectorAll('[data-part="action"]');
    expect([...actions].map((a) => a.textContent)).toEqual(["STOP_PB", "STOP_PB"]);
  });

  it("tints assertion failure windows", () => {
    const trace = tankNormal as Trace;
    const failing: Trace = {
      ...trace,
      outcome: "failed",
      assertions: trace.assertions.map((a, i) =>
        i === 0
          ? {
              ...a,
              status: "failed",
              failures: [{ start_ms: 4000, end_ms: 6000, message: "Overflowed." }],
            }
          : a,
      ),
    };
    show(failing);
    const w = document.querySelector('[data-part="failure-window"]') as HTMLElement;
    expect(w.getAttribute("title")).toBe(`${trace.assertions[0].id}: Overflowed.`);
    expect(w.className).toContain("bg-danger-surface");
    expect(w.className).toContain("border-danger");
  });

  it("moves the cursor with the keyboard and plays with Space", () => {
    const { plot } = show(tankNormal as Trace);
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(time()).toBe("0.05 / 33.00 s");
    fireEvent.keyDown(plot, { key: "ArrowRight", shiftKey: true });
    expect(time()).toBe("1.05 / 33.00 s");
    fireEvent.keyDown(plot, { key: "End" });
    expect(time()).toBe("32.95 / 33.00 s");
    fireEvent.keyDown(plot, { key: "Home" });
    expect(time()).toBe("0.00 / 33.00 s");
    fireEvent.keyDown(plot, { key: " " });
    expect(screen.getByRole("button", { name: "Pause (Space)" })).toBeInTheDocument();
  });

  it("keeps every view in step: the cursor value follows the cursor", () => {
    const trace = tankNormal as Trace;
    const { plot } = show(trace);
    const inlet = trace.signals.find((s) => s.name === "INLET")!;
    const k = inlet.values.indexOf(true);
    for (let i = 0; i < k; i++) fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(value("INLET")).toBe("value TRUE");
    expect(
      row("INLET").querySelector('[data-slot="tag-chip"]')!.getAttribute("data-energised"),
    ).toBe("true");
  });

  it("zooms around the cursor and fits again", () => {
    const { plot } = show(tankNormal as Trace);
    const range = () => document.querySelector('[data-part="view-range"]')!.textContent;
    expect(range()).toBe("0.0–33.0 s");
    fireEvent.keyDown(plot, { key: "End" });
    fireEvent.keyDown(plot, { key: "+" });
    expect(range()).toBe("16.5–33.0 s");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in (+)" }));
    expect(range()).toBe("24.7–33.0 s"); // around the cursor at 32.95 s
    fireEvent.keyDown(plot, { key: "-" });
    expect(range()).toBe("16.5–33.0 s");
    fireEvent.keyDown(plot, { key: "0" });
    expect(range()).toBe("0.0–33.0 s");
    expect(screen.getByRole("button", { name: "Fit the whole trace (0)" })).toBeDisabled();
  });

  it("virtualises rows when there are many", () => {
    const trace = tankNormal as Trace;
    const many: TraceSignal[] = Array.from({ length: VIRTUALISE_AFTER * 4 }, (_, i) => ({
      ...trace.signals[10],
      name: `T${i}.level_l`,
    }));
    // The virtualiser sizes its scroll area from clientHeight, which jsdom reports as 0.
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PLOT_WIDTH);
    show({ ...trace, signals: [...trace.signals, ...many] });
    const rendered = document.querySelectorAll("[data-signal]").length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(trace.signals.length + many.length);
    height.mockRestore();
    width.mockRestore();
  });

  it("grows as a live trace streams in and follows its newest sample", () => {
    const trace = tankNormal as Trace;
    const store = TraceStore.live({
      plantId: trace.plant.id,
      scenario: trace.scenario,
      stepMs: trace.step_ms,
      signals: trace.signals.map(({ values: _values, ...header }) => header),
    });
    const chunk = (from: number, to: number) => ({
      t_ms: trace.t_ms.slice(from, to),
      signals: trace.signals.map((s) => ({ name: s.name, values: s.values.slice(from, to) })),
      events: trace.events.filter(
        (e) => e.t_ms >= trace.t_ms[from] && e.t_ms < (trace.t_ms[to] ?? Infinity),
      ),
    });
    show(store);
    expect(screen.getByRole("button", { name: /Following live/ })).toBeInTheDocument();
    act(() => store.append(chunk(0, 100)));
    expect(time()).toBe("4.95 / 5.00 s");
    act(() => store.append(chunk(100, 200)));
    expect(time()).toBe("9.95 / 10.00 s");
    expect(value("INLET")).toBe(
      `value ${trace.signals.find((s) => s.name === "INLET")!.values[199] ? "TRUE" : "FALSE"}`,
    );
    fireEvent.keyDown(screen.getByRole("group", { name: /^Trace plot/ }), { key: "Home" });
    act(() => store.append(chunk(200, 300)));
    expect(time()).toBe("0.00 / 15.00 s");
    fireEvent.click(screen.getByRole("button", { name: /Follow live/ }));
    expect(time()).toBe("14.95 / 15.00 s");
  });
});
