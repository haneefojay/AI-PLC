import type { PlantSpec, Trace } from "@aiplc/ts-contracts";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import motorDetail from "../../../e2e/fixtures/plants/motor-start-stop.json";
import motorNormal from "../../../e2e/fixtures/plants/motor-start-stop.normal.trace.json";
import sorter from "../../../e2e/fixtures/plants/sorter.json";
import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";
import tankStuck from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

import { TraceStore, useTraceSnapshot } from "@/components/trace/trace-store";

import { isPassive, plantModel } from "./plant-model";
import { PlantView } from "./plant-view";
import { SETTLING, settlingTrace } from "./settling-fixture";

const TANK = plantModel(tankDetail.definition as PlantSpec);
const MOTOR = plantModel(motorDetail.definition as PlantSpec);
const SETTLE = plantModel(SETTLING);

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

const devicesOf = (plant: typeof TANK) =>
  plant.spec.diagram!.items.flatMap((it) => (isPassive(it) ? [] : [it]));
const item = (ref: string) => document.querySelector(`[data-ref="${ref}"]`)!;

describe("PlantView", () => {
  it("shows the composer's signal paths without inventing readings before simulation", () => {
    const plant = plantModel(sorter.detail.definition as unknown as PlantSpec);
    const store = TraceStore.live({
      plantId: plant.spec.id,
      scenario: "feedback-0",
      stepMs: 50,
      signals: [
        {
          name: "EYE",
          type: "BOOL",
          source: "plant",
          kind: "input",
          iec_location: "%IX0.2",
          unit: null,
          faulted: true,
        },
      ],
    });
    render(<Live store={store} plant={plant} cursorMs={0} />);
    const paths = screen.getByRole("list", { name: "Plant connections" });
    expect(paths).toHaveTextContent("EYE");
    expect(paths).toHaveTextContent("%IX0.2");
    expect(paths).toHaveTextContent("DIVERT");
    expect(paths).not.toHaveTextContent(/TRUE|FALSE|No sample|FAULT INJECTED/);
    act(() =>
      store.append({
        t_ms: [0],
        signals: [{ name: "EYE", values: [false] }],
        events: [{ t_ms: 0, type: "fault_on", fault: "feedback-0" }],
      }),
    );
    expect(paths).toHaveTextContent("FALSE");
    expect(paths).toHaveTextContent("FAULT INJECTED");
    expect(paths).toHaveTextContent("No sample");
  });

  it("draws every item of the tank plant from its definition", () => {
    show(TANK, tankNormal as Trace, 8.4);
    for (const { ref } of devicesOf(TANK)) expect(item(ref)).not.toBeNull();
    expect(document.querySelectorAll('[data-part="links"] path')).toHaveLength(
      TANK.spec.diagram!.links.length,
    );
    expect(item("V1").getAttribute("data-state")).toBe("on");
    expect(item("P1").getAttribute("data-state")).toBe("off");
  });

  it("draws every item of the motor plant from its definition", () => {
    show(MOTOR, motorNormal as Trace, 4);
    for (const { ref } of devicesOf(MOTOR)) expect(item(ref)).not.toBeNull();
    expect(item("M1").getAttribute("data-state")).toBe("on");
    expect(item("M1").textContent).toContain("running");
  });

  it("draws a passive item without a state, and says that it is not simulated", () => {
    const diagram = TANK.spec.diagram!;
    const filter = {
      passive: true,
      id: "FILTER",
      symbol: "filter_column",
      x: 300,
      y: 60,
      label: "Sand and carbon filter",
    } as const;
    const plant = plantModel({
      ...TANK.spec,
      diagram: {
        ...diagram,
        items: [...diagram.items, filter],
        links: [...diagram.links, { from: "T1", to: "FILTER", kind: "pipe" }],
      },
    });
    // Mid-fault, with a device energised: nothing of it reaches the passive item.
    show(plant, tankStuck as Trace, 13.5);
    const drawn = document.querySelector('[data-symbol="filter_column"]')!;
    expect(drawn.closest("[data-state], [data-faulted]")).toBeNull();
    expect(drawn.outerHTML).not.toMatch(/energised|warning|danger|success|FAULT/);
    expect([...drawn.querySelectorAll("tspan")].map((t) => t.textContent)).toEqual([
      "Sand and",
      "carbon filter,",
      "not simulated",
    ]);
    expect(document.querySelectorAll('[data-part="links"] path')).toHaveLength(
      diagram.links.length + 1,
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(
      /; Sand and carbon filter, not simulated\.$/,
    );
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

  it("links and marks a settling tank like a tank", () => {
    show(SETTLE, settlingTrace({ STOP_PB: false, MODE_SEL: true, "AP1.running": true }), 0);
    const [air, sludge] = document.querySelectorAll('[data-part="links"] path');
    // Two separate pipes: straight up from the air pump, and down beside the sludge valve into its
    // left port. V1 is right of the tank here, so its pipe leaves near the tank's right wall.
    expect(air!.getAttribute("d")).toBe("M145 150 V172");
    expect(sludge!.getAttribute("d")).toBe("M182 150 V191 H200");
    expect(item("T2").getAttribute("data-state")).toBe("level");
    expect(item("AP1").getAttribute("data-state")).toBe("on");
    expect(item("STOP_PB").getAttribute("data-state")).toBe("pressed");
    expect(item("MODE_SEL").getAttribute("data-state")).toBe("turned");
    expect(item("ESTOP").getAttribute("data-state")).toBe("off");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Reactor 65.0 % · 6.5 L · 182 NTU",
    );
  });

  it("states an overflowing settling tank", () => {
    show(SETTLE, settlingTrace({ "T2.overflow": true, "T2.level_pct": 100 }), 0);
    expect(item("T2").getAttribute("data-state")).toBe("overflow");
  });

  it("feeds a settling tank from above near its left wall, as a tank", () => {
    const above = plantModel({
      ...SETTLING,
      diagram: {
        ...SETTLING.diagram!,
        items: [
          { ref: "AP1", symbol: "air_pump", x: 0, y: 0 },
          { ref: "T2", symbol: "settling_tank", x: 100, y: 60 },
        ],
        links: [{ from: "AP1", to: "T2", kind: "pipe" }],
      },
    });
    show(above, settlingTrace(), 0);
    const d = document.querySelector('[data-part="links"] path')!.getAttribute("d");
    expect(d).toMatch(/ H114 V60$/);
  });

  it.each([
    ["a valve under the tank", "V1", "valve", 150, "M142 150 V191 H150"],
    ["a valve at the tank's left wall", "V1", "valve", 90, "M134 150 V191 H126"],
    ["a valve left of the tank", "V1", "valve", 40, "M108 150 V191 H76"],
    ["a pump under the tank", "P1", "pump", 110, "M125 150 V180"],
    ["a pump right of the tank", "P1", "pump", 200, "M182 150 V195 H200"],
  ] as const)("joins %s without running along the tank", (_, ref, symbol, x, path) => {
    const below = plantModel({
      ...SETTLING,
      components: [
        ...SETTLING.components,
        {
          id: "P1",
          type: "pump",
          params: { flow_lps: 1, tank: "T2", feedback_delay_s: 0 },
          bind: { command: "AIR_PUMP" },
        },
      ],
      diagram: {
        ...SETTLING.diagram!,
        items: [
          { ref: "T2", symbol: "settling_tank", x: 100, y: 0 },
          { ref, symbol, x, y: 180 },
        ],
        links: [{ from: "T2", to: ref, kind: "pipe" }],
      },
    });
    show(below, settlingTrace(), 0);
    expect(document.querySelector('[data-part="links"] path')!.getAttribute("d")).toBe(path);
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
