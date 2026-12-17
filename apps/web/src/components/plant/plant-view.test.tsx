import type { PlantSpec, Trace } from "@aiplc/ts-contracts";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import motorDetail from "../../../e2e/fixtures/plants/motor-start-stop.json";
import motorNormal from "../../../e2e/fixtures/plants/motor-start-stop.normal.trace.json";
import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";
import tankStuck from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

import { TraceStore, useTraceSnapshot } from "@/components/trace/trace-store";

import { plantModel } from "./plant-model";
import { PlantView } from "./plant-view";

const TANK = plantModel(tankDetail.definition as PlantSpec);
const MOTOR = plantModel(motorDetail.definition as PlantSpec);

function Live({
  store,
  plant,
  cursorMs,
}: {
  store: TraceStore;
  plant: typeof TANK;
  cursorMs: number;
}) {
  const snapshot = useTraceSnapshot(store);
  return <PlantView plant={plant} snapshot={snapshot} cursorMs={cursorMs} />;
}

function show(plant: typeof TANK, trace: Trace, seconds: number) {
  const store = TraceStore.fromTrace(trace);
  return render(<Live store={store} plant={plant} cursorMs={seconds * 1000} />);
}

const item = (ref: string) => document.querySelector(`[data-ref="${ref}"]`)!;

describe("PlantView", () => {
  it("draws every item of the tank plant from its definition", () => {
    show(TANK, tankNormal as Trace, 8.4);
    for (const it of TANK.spec.diagram!.items) expect(item(it.ref)).not.toBeNull();
    expect(document.querySelectorAll('[data-part="links"] path')).toHaveLength(
      TANK.spec.diagram!.links.length,
    );
    expect(item("V1").getAttribute("data-state")).toBe("on");
    expect(item("P1").getAttribute("data-state")).toBe("off");
  });

  it("draws every item of the motor plant from its definition", () => {
    show(MOTOR, motorNormal as Trace, 4);
    for (const it of MOTOR.spec.diagram!.items) expect(item(it.ref)).not.toBeNull();
    expect(item("M1").getAttribute("data-state")).toBe("on");
    expect(item("M1").textContent).toContain("running");
  });

  it("names the drawing with every device's state at the cursor", () => {
    show(TANK, tankNormal as Trace, 0);
    const img = screen.getByRole("img");
    expect(img).toHaveAccessibleName(/^Tank fill and drain at 0\.00 s: Inlet closed; /);
    expect(img.getAttribute("aria-label")).toContain("E-stop released");
  });

  it("frames the faulted switch and says what it should read", () => {
    show(TANK, tankStuck as Trace, 13.5);
    const lsh = item("LSH");
    expect(lsh.getAttribute("data-faulted")).toBe("true");
    expect(lsh.textContent).toContain("FAULT INJECTED");
    expect(lsh.textContent).toContain("should read TRUE");
    expect(item("LSL").getAttribute("data-faulted")).toBeNull();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "fault injected: stuck at FALSE, should read TRUE",
    );
  });

  it("has nothing to animate (reduced motion changes nothing)", () => {
    const { container } = show(TANK, tankNormal as Trace, 8.4);
    expect(container.querySelector("animate, animateTransform, animateMotion")).toBeNull();
    expect(container.innerHTML).not.toMatch(/animate-|transition/);
  });

  it("explains a plant without a diagram", () => {
    const bare = plantModel({ ...TANK.spec, diagram: null });
    show(bare, tankNormal as Trace, 0);
    expect(screen.getByText(/no diagram layout/)).toBeInTheDocument();
  });

  it("follows a live trace as chunks arrive (streamed data for F4)", () => {
    const trace = motorNormal as Trace;
    const store = TraceStore.live({
      plantId: trace.plant.id,
      scenario: trace.scenario,
      stepMs: trace.step_ms,
      signals: trace.signals.map(({ values: _values, ...header }) => header),
    });
    const chunk = (from: number, to: number) => ({
      t_ms: trace.t_ms.slice(from, to),
      signals: trace.signals.map((s) => ({ name: s.name, values: s.values.slice(from, to) })),
    });
    const k = trace.signals.find((s) => s.name === "M1.running")!.values.indexOf(true);
    act(() => store.append(chunk(0, 10)));
    const { rerender } = render(<Live store={store} plant={MOTOR} cursorMs={Infinity} />);
    expect(item("M1").getAttribute("data-state")).toBe("off");
    act(() => store.append(chunk(10, k + 1)));
    rerender(<Live store={store} plant={MOTOR} cursorMs={Infinity} />);
    expect(item("M1").getAttribute("data-state")).toBe("on");
  });
});
