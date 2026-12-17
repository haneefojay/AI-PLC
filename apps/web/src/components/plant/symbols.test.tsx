import type { DiagramItem, DiagramSymbol, PlantFault, PlantSpec } from "@aiplc/ts-contracts";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";

import type { DeviceState } from "./plant-model";
import { FaultFrame, itemBox, labelRight, SymbolLabels, SymbolShape } from "./symbols";

const SPEC = tankDetail.definition as PlantSpec;
const STUCK = SPEC.faults.find((f) => f.type === "stuck_sensor") as PlantFault;

function draw(symbol: DiagramSymbol, patch: Partial<DeviceState>, ref = "X1") {
  const item: DiagramItem = { ref, symbol, x: 40, y: 40, label: "Device" };
  const state: DeviceState = {
    ref,
    symbol,
    label: "Device",
    words: "",
    on: false,
    pressed: false,
    ...patch,
  };
  const box = itemBox(item);
  const { container } = render(
    <svg>
      <SymbolShape item={item} state={state} box={box} spec={SPEC} />
      <SymbolLabels item={item} state={state} box={box} name="Name" />
      <FaultFrame item={item} state={state} box={box} labelEnd={labelRight(item, state, box)} />
    </svg>,
  );
  const shape = container.querySelector(`[data-symbol="${symbol}"]`)!;
  return { container, shape, text: container.textContent ?? "" };
}

const classes = (el: Element | null) => el?.getAttribute("class") ?? "";

describe("plant symbols: each symbol in each state, shown by shape or fill and words", () => {
  it("tank: liquid to the level, the level and litres in words, switch set points", () => {
    const { container, text } = draw("tank", { levelPct: 57.6, words: "57.6 % · 172.8 L" }, "T1");
    const liquid = container.querySelector('[data-part="liquid"]')!;
    expect(Number(liquid.getAttribute("height"))).toBeCloseTo((148 * 57.6) / 100, 1);
    expect(text).toContain("57.6 %");
    expect(text).toContain("172.8 L");
    expect(text).toContain("80 %"); // LSH set point
    expect(text).toContain("10 %"); // LSL set point
  });

  it("tank: overflow in danger with words", () => {
    const { shape, text } = draw(
      "tank",
      { levelPct: 100, overflow: true, words: "100 % · overflow" },
      "T1",
    );
    expect(classes(shape.querySelector("rect"))).toContain("stroke-danger");
    expect(text).toContain("overflow");
  });

  it.each([
    ["valve", "open · 6.0 L/s"],
    ["pump", "running · 8.0 L/s"],
    ["motor", "running"],
    ["lamp", "on"],
  ] as const)("%s: energised when on, neutral when off", (symbol, words) => {
    const on = draw(symbol, { on: true, words });
    expect(classes(on.shape.firstElementChild)).toContain("fill-energised-surface");
    expect(on.text).toContain(words);
    const off = draw(symbol, { on: false, words: symbol === "valve" ? "closed" : "off" });
    expect(classes(off.shape.firstElementChild)).toContain("fill-panel");
    expect(off.text).toContain(symbol === "valve" ? "closed" : "off");
  });

  it("valve: travel in words", () => {
    expect(draw("valve", { on: true, words: "opening 40 %" }).text).toContain("opening 40 %");
  });

  it("level switch: its tag on the plate and what the PLC reads", () => {
    const { text } = draw("level_switch", { tag: "LS_HIGH", words: "reads TRUE" });
    expect(text).toContain("LS_HIGH");
    expect(text).toContain("Device · reads TRUE");
  });

  it("level sensor: LT and the reading", () => {
    const { text } = draw("level_sensor", { tag: "LEVEL", words: "57.5 %" });
    expect(text).toContain("LT");
    expect(text).toContain("57.5 %");
  });

  it.each(["pushbutton", "selector"] as const)("%s: pressed is heavier and sunken", (symbol) => {
    const pressed = draw(symbol, { pressed: true, words: "pressed" });
    const rect = pressed.shape.querySelector("rect")!;
    expect(classes(rect)).toContain("fill-sunken");
    expect(rect.getAttribute("stroke-width")).toBe("2.5");
    expect(pressed.text).toContain("pressed");
    const released = draw(symbol, { pressed: false, words: "released" });
    expect(classes(released.shape.querySelector("rect"))).toContain("fill-panel");
    expect(released.text).toContain("released");
  });

  it("E-stop: pressed in danger with words; released neutral", () => {
    const pressed = draw("estop", { pressed: true, words: "PRESSED" });
    expect(classes(pressed.shape.querySelector("circle"))).toContain("stroke-danger");
    expect(pressed.text).toContain("PRESSED");
    const released = draw("estop", { pressed: false, words: "released" });
    expect(classes(released.shape.querySelector("circle"))).not.toContain("danger");
    expect(released.text).toContain("released");
  });

  it("fault: a dashed warning frame, FAULT INJECTED, what it does and what it should read", () => {
    const { container, text } = draw("level_switch", {
      tag: "LS_HIGH",
      words: "reads FALSE",
      fault: STUCK,
      shouldRead: "TRUE",
    });
    const frame = container.querySelector('[data-part="fault"] rect')!;
    expect(frame.getAttribute("stroke-dasharray")).toBe("4 3");
    expect(classes(frame)).toContain("stroke-warning");
    expect(text).toContain("FAULT INJECTED");
    expect(text).toContain("stuck at FALSE");
    expect(text).toContain("should read TRUE");
  });

  it("no fault: no frame", () => {
    const { container } = draw("pump", { words: "off" });
    expect(container.querySelector('[data-part="fault"]')).toBeNull();
  });
});
