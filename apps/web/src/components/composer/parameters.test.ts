import type { PlantComponent, PlantState } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import catalogue from "../../../../../schemas/plant.schema.json";
import sorter from "../../../e2e/fixtures/plants/sorter.json";
import { prepareEdit } from "./parameters";

const state = {
  revision: 2,
  status: "draft",
  components: sorter.components,
  detail: sorter.detail,
} as unknown as PlantState;
function single(part: PlantComponent) {
  return {
    ...state,
    components: [{ ...part }],
    detail: { ...state.detail!, definition: { ...state.detail!.definition, components: [part] } },
  };
}

describe("parameter editing against the plant catalogue", () => {
  it("resolves local references, shows effective defaults and retains the original topology", () => {
    const edit = prepareEdit(state, catalogue, { "BELT.period_s": "1.6", "GATE.bind": "WRONG" });
    expect(edit?.valid).toBe(true);
    expect(edit?.groups.get("GATE")).toMatchObject([
      { value: "0.2", bounds: "> 0, ≤ 60", unit: "s" },
    ]);
    expect(edit?.components).toEqual([
      { ...sorter.components[0], params: { period_s: 1.6 } },
      sorter.components[1],
    ]);
    expect(sorter.components[0].params?.period_s).toBe(2);
  });
  it.each(["", "0", "-1", "1e400", "60.001", "NaN"])("rejects a period of %s", (value) => {
    expect(prepareEdit(state, catalogue, { "BELT.period_s": value })?.valid).toBe(false);
  });
  it("respects inclusive and exclusive endpoints", () => {
    for (const value of ["0.1", "60"])
      expect(prepareEdit(state, catalogue, { "BELT.period_s": value })?.valid).toBe(true);
    expect(prepareEdit(state, catalogue, { "GATE.feedback_delay_s": "0" })?.valid).toBe(false);
    expect(prepareEdit(state, catalogue, { "GATE.feedback_delay_s": "1" })?.components[1]).toEqual({
      ...sorter.components[1],
      params: { feedback_delay_s: 1 },
    });
  });
  it("never exposes tank links and validates the switch position and hysteresis together", () => {
    const model = single({
      id: "HIGH",
      type: "level_switch",
      params: { tank: "T1", true_when: "above", at_pct: 80, hysteresis_pct: 2 },
      bind: { output: "T1_HIGH" },
    });
    const edit = prepareEdit(model, catalogue, { "HIGH.true_when": "below", "HIGH.tank": "T2" });
    expect(edit?.groups.get("HIGH")?.map((f) => f.name)).not.toContain("tank");
    expect(edit?.components[0].params).toMatchObject({ tank: "T1", true_when: "below" });
    expect(prepareEdit(model, catalogue, { "HIGH.true_when": "sideways" })?.valid).toBe(false);
    expect(prepareEdit(model, catalogue, { "HIGH.at_pct": "1" })?.valid).toBe(false);
  });
  it("rejects initial volume exceeding capacity and missing catalogue information", () => {
    const model = single({
      id: "T1",
      type: "tank",
      params: { initial_l: 80, capacity_l: 100, inflow_lps: 0, outflow_lps: 0 },
    });
    expect(prepareEdit(model, catalogue, { "T1.capacity_l": "60" })?.valid).toBe(false);
    expect(prepareEdit(model, {}, {})).toBeNull();
    expect(prepareEdit({ ...state, components: [] }, catalogue, {})).toBeNull();
  });
});
