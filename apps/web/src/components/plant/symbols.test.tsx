import type { DiagramItem, DiagramSymbol, PlantFault, PlantSpec } from "@aiplc/ts-contracts";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";

import { plantModel, type DeviceState } from "./plant-model";
import { SETTLING } from "./settling-fixture";
import { FaultFrame, itemBox, labelRight, SymbolLabels, SymbolShape } from "./symbols";

const SPEC = tankDetail.definition as PlantSpec;
const STUCK = SPEC.faults.find((f) => f.type === "stuck_sensor") as PlantFault;

function draw(symbol: DiagramSymbol, patch: Partial<DeviceState>, ref = "X1", spec = SPEC) {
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
  const box = itemBox(item, state.tag);
  const { container } = render(
    <svg>
      <SymbolShape item={item} state={state} box={box} spec={spec} />
      <SymbolLabels item={item} state={state} box={box} name="Name" />
      <FaultFrame
        item={item}
        state={state}
        box={box}
        labelEnd={labelRight(item, state, box)}
        plant={plantModel(spec)}
      />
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

  it("settling tank: a tank with its turbidity in words and every float's set point", () => {
    const words = "65.0 % · 6.5 L · 182 NTU";
    const { container, text } = draw("settling_tank", { levelPct: 65, words }, "T2", SETTLING);
    const liquid = container.querySelector('[data-part="liquid"]')!;
    expect(Number(liquid.getAttribute("height"))).toBeCloseTo((148 * 65) / 100, 1);
    for (const part of ["65.0 %", "6.5 L", "182 NTU"]) expect(text).toContain(part);
    const marks = [...container.querySelectorAll('[data-symbol="settling_tank"] text')];
    expect(marks.map((m) => m.textContent)).toEqual(["20 %", "70 %", "85 %"]);
    // Each mark is a full line of text away from the next.
    const ys = marks.map((m) => Number(m.getAttribute("y"))).sort((a, b) => a - b);
    ys.slice(1).forEach((y, i) => expect(y - ys[i]!).toBeGreaterThan(12));
  });

  it("settling tank: overflow in danger, turbidity still shown", () => {
    const { shape, text } = draw(
      "settling_tank",
      { levelPct: 100, overflow: true, words: "100 % · overflow · 400 NTU" },
      "T2",
      SETTLING,
    );
    expect(classes(shape.querySelector("rect"))).toContain("stroke-danger");
    expect(text).toContain("overflow");
    expect(text).toContain("400 NTU");
  });

  it("air pump: not drawn as a liquid pump", () => {
    const path = (symbol: DiagramSymbol) =>
      draw(symbol, { words: "off" }).shape.querySelector("path")!.getAttribute("d");
    expect(path("air_pump")).not.toBe(path("pump"));
  });

  it.each([
    ["valve", "open · 6.0 L/s"],
    ["pump", "running · 8.0 L/s"],
    ["air_pump", "running"],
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

  it("level switch: the plate grows to hold a long tag", () => {
    const width = (tag: string) =>
      Number(draw("level_switch", { tag }).shape.querySelector("rect")!.getAttribute("width"));
    expect(width("LS_HIGH")).toBe(70);
    expect(width("T2_OVERFLOW")).toBeGreaterThan(90);
  });

  it("turbidity sensor: AT and the reading; a fault says what it reads, inside the frame", () => {
    const { container, text } = draw(
      "turbidity_sensor",
      { tag: "TURBIDITY", words: "10000 · 1000 NTU", fault: SETTLING.faults[1] },
      "TU1",
      SETTLING,
    );
    expect(text).toContain("AT");
    expect(text).toContain("10000 · 1000 NTU");
    expect(text).toContain("short circuit, reads 1000 NTU");
    const frame = container.querySelector('[data-part="fault"] rect')!;
    const bottom = Number(frame.getAttribute("y")) + Number(frame.getAttribute("height"));
    for (const line of container.querySelectorAll('[data-part="fault"] text')) {
      expect(Number(line.getAttribute("y"))).toBeLessThan(bottom);
    }
  });

  it("selector: turned is heavier and sunken, with its value", () => {
    const turned = draw("selector", { turned: true, words: "TRUE" });
    expect(classes(turned.shape.querySelector("rect"))).toContain("fill-sunken");
    expect(turned.text).toContain("TRUE");
    const rest = draw("selector", { turned: false, words: "FALSE" });
    expect(classes(rest.shape.querySelector("rect"))).toContain("fill-panel");
  });

  it("pushbutton: pressed is heavier and sunken", () => {
    const symbol = "pushbutton";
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
