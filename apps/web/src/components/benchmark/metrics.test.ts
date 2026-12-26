import { describe, expect, it } from "vitest";
import { BENCHMARK, MATCHED, publication } from "../../../e2e/fixtures/benchmark";
import { comparisonCsv, taskCsv } from "./csv";
import { heldOutFaults, interval, points, stageEstimate } from "./metrics";

describe("benchmark measurements", () => {
  it("scales fractions exactly once and keeps missing values distinct from zero", () => {
    const half = { passed: 1, total: 2, rate: 0.5 };
    const estimate = { value: 50, low: 0, high: 100 };
    expect(stageEstimate(half)?.value).toBe(50);
    expect(stageEstimate(half, estimate)).toEqual(estimate);
    expect(interval(estimate)).toBe("[0.0, 100.0]");
    expect(interval(stageEstimate(half))).toBe("Unavailable");
    expect(stageEstimate({ passed: 0, total: 0, rate: null })).toBeUndefined();
    expect(points(-1.51)).toBe("-1.5 pp");
    expect(points(0)).toBe("0.0 pp");
  });
  it("counts held-out fault cases across scored repeats, not tasks or visible cases", () => {
    const s = publication(true).summary;
    const part = s.tasks[0].results[0].stages.repaired.held_out;
    part.fault_scenarios = 4;
    part.fault_scenarios_passed = 2;
    expect(heldOutFaults(s, "repaired")).toEqual({ passed: 5, total: 8, rate: 5 / 8 });
    expect(heldOutFaults({ ...s, tasks: [] }, "repaired").rate).toBeNull();
  });
});
describe("report CSV", () => {
  it("exports four stages per scored repeat, including the separate baseline effort", () => {
    const lines = taskCsv(BENCHMARK).trimEnd().split("\n");
    expect(lines).toHaveLength(5);
    expect(lines[0].split(",")).toHaveLength(27);
    expect(lines[1]).toContain(
      ",first_answer,True,,,1,1,False,failed_check,A2,1,0,2,3,312,False,9000,3000,0.07",
    );
    expect(lines[4]).toContain(
      ",structured_text,False,compile_error,,1,0,False,compile_error,,1,0,,,,,3000,1000,0.02",
    );
    expect(taskCsv({ ...BENCHMARK, model: { ...BENCHMARK.model, model: 'a,"b"' } })).toContain(
      '"a,""b"""',
    );
  });
  it("exports matched counts, signed differences and empty bounds", () => {
    const item = (right: boolean) => {
      const { id, published_at, summary } = publication(right);
      return {
        ...summary,
        id,
        published_at,
        model: summary.model.model,
        provider: summary.model.provider,
      };
    };
    const data = structuredClone(MATCHED);
    data.difference.visible.repaired = { value: -20, low: null, high: null };
    const text = comparisonCsv(item(false), item(true), data);
    expect(text).toContain(
      ",2,5,0,10000,visible,repaired,%,100,100,100,80,66.66666666666667,100,-20,,\n",
    );
    expect(text).toContain(",held_out,repaired_minus_first_answer,pp,60,0,100,40,0,");
  });
});
