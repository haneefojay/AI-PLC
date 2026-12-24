import type { LadderLogic, LadderModel, LadderRung } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import mixer from "../../../../../schemas/examples/ladder/valid-batch-mixer.json";
import everyElement from "../../../../../schemas/examples/ladder/valid-every-element.json";
import vectors from "../../../../../schemas/examples/ladder-vectors/power-flow.json";

import { rungPower, type ReadValue } from "./ladder-power";

type Values = Record<string, boolean | number>;
const MODELS: Record<string, LadderModel> = {
  "valid-batch-mixer.json": mixer as unknown as LadderModel,
  "valid-every-element.json": everyElement as unknown as LadderModel,
};

const reader =
  (values: Values): ReadValue =>
  (ref) =>
    values[ref] ?? null;

/** The values a rung changes: its outputs and its block's members. */
function written(rung: LadderRung): string[] {
  if (rung.kind === "st") return [rung.st.split(":=")[0].trim()];
  const block = rung.block ? ["Q", "ET", "CV"].map((m) => `${rung.block!.name}.${m}`) : [];
  return [...block, ...(rung.outputs ?? []).map((output) => output.tag)];
}

describe("the shared power-flow vectors (ladder-model.md §2)", () => {
  // The vectors hold the power each rung had during the scan, and the values at its end. A rung sees
  // what the rungs above it wrote in this scan and the previous values of the rest, so the scan is
  // replayed rung by rung.
  it.each(vectors.cases)("$name", ({ ladder, scans }) => {
    const model = MODELS[ladder];
    let values: Values | null = null;
    for (const [n, scan] of scans.entries()) {
      const end = scan.values as unknown as Values;
      const seen: Values = values ?? initial(model);
      for (const point of model.io) {
        if (point.direction === "input") seen[point.tag] = end[point.tag];
      }
      for (const rung of model.rungs) {
        if (rung.kind === "logic") {
          const { conditions } = rungPower(rung, reader(seen));
          const expected = (scan.power as Record<string, boolean>)[rung.id];
          expect(conditions, `scan ${n}, ${rung.id}`).toBe(expected ? "on" : "off");
        }
        // The rung's outputs do not change its own power (rule 3), so read before writing. A later
        // rung may write the same tag again (set and reset): take this rung's own effect.
        // Its block is updated first: the outputs follow the new Q.
        if (rung.kind === "logic" && rung.block) {
          for (const m of ["Q", "ET", "CV"].map((m) => `${rung.block!.name}.${m}`)) {
            if (m in end) seen[m] = end[m];
          }
        }
        const before = { ...seen };
        for (const name of written(rung)) {
          if (name in end) seen[name] = effect(rung, name, before) ?? end[name];
        }
      }
      values = { ...end };
    }
  });
});

function initial(model: LadderModel): Values {
  const values: Values = {};
  for (const p of model.io) values[p.tag] = p.type === "BOOL" ? false : 0;
  for (const v of model.variables) values[v.name] = v.initial ?? (v.type === "BOOL" ? false : 0);
  for (const time of model.times ?? []) values[time.name] = time.value_ms;
  for (const rung of model.rungs) {
    if (rung.kind === "logic" && rung.block) {
      values[`${rung.block.name}.Q`] = false;
      values[`${rung.block.name}.${rung.block.type.startsWith("t") ? "ET" : "CV"}`] = 0;
    }
  }
  return values;
}

/** What a set, reset or move does to its tag; undefined for what only the vectors know. */
function effect(rung: LadderRung, name: string, seen: Values): boolean | number | undefined {
  if (rung.kind !== "logic") return undefined;
  const output = (rung.outputs ?? []).find((o) => o.tag === name);
  if (!output || output.type === "coil") return undefined;
  const on = rungPower(rung, reader(seen)).outputs === "on";
  if (!on) return seen[name];
  if (output.type === "move") {
    return typeof output.value === "string" ? seen[output.value] : output.value;
  }
  return output.type === "set";
}

const no = (tag: string): LadderLogic => ({ type: "no", tag });
const nc = (tag: string): LadderLogic => ({ type: "nc", tag });

function rung(logic: LadderLogic, more: Partial<Extract<LadderRung, { kind: "logic" }>> = {}) {
  return {
    id: "r",
    kind: "logic",
    comment: "Test",
    logic,
    outputs: [{ type: "coil", tag: "Y" }],
    ...more,
  } as LadderRung;
}

describe("values that were not recorded", () => {
  it.each([
    ["alone", no("A"), {}, "unknown"],
    ["a closed contact", nc("A"), {}, "unknown"],
    [
      "in series with an open contact",
      { type: "series", items: [no("A"), no("B")] },
      { B: false },
      "off",
    ],
    [
      "in series with a closed one",
      { type: "series", items: [no("A"), no("B")] },
      { B: true },
      "unknown",
    ],
    ["beside a passing branch", { type: "parallel", items: [no("A"), no("B")] }, { B: true }, "on"],
    [
      "beside an open branch",
      { type: "parallel", items: [no("A"), no("B")] },
      { B: false },
      "unknown",
    ],
    ["in a comparison", { type: "compare", op: ">", left: "L", right: 5 }, {}, "unknown"],
    ["as the right side", { type: "compare", op: ">", left: "L", right: "M" }, { L: 1 }, "unknown"],
  ] as [string, LadderLogic, Values, string][])("%s", (_, logic, values, expected) => {
    expect(rungPower(rung(logic), reader(values)).conditions).toBe(expected);
  });

  it("never turns a missing value into an element that is off", () => {
    const { elements } = rungPower(rung({ type: "series", items: [no("A"), nc("B")] }), () => null);
    expect(elements.get("logic.items[0]")).toEqual({ in: "on", pass: "unknown", out: "unknown" });
    expect(elements.get("logic.items[1]")!.pass).toBe("unknown");
    expect(elements.get("outputs[0]")!.pass).toBe("unknown");
  });

  it("takes power after a block from its recorded Q only", () => {
    const timer = rung(no("A"), { block: { type: "ton", name: "T1", preset_ms: 100 } });
    // The conditions hold, but whether the time has passed was not recorded.
    expect(rungPower(timer, reader({ A: true })).outputs).toBe("unknown");
    expect(rungPower(timer, reader({ A: true, "T1.Q": false })).outputs).toBe("off");
    expect(rungPower(timer, reader({ "T1.Q": true })).outputs).toBe("on");
  });

  it("draws a latched coil from its tag, not from the power", () => {
    const latch = rung(no("A"), { outputs: [{ type: "set", tag: "Y" }] });
    const coil = rungPower(latch, reader({ A: false, Y: true })).elements.get("outputs[0]");
    expect(coil).toEqual({ in: "off", pass: "on", out: "off" });
  });
});
