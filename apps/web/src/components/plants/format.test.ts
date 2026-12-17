import type { AssertionResult, Trace } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";

import { ruleOutcome, shortHash, tallyResults } from "./format";

const rule = (status: "passed" | "failed", checks: number): AssertionResult => ({
  id: "A1",
  fixed: false,
  text: "",
  expression: "",
  status,
  checks,
  failures: [],
});

describe("ruleOutcome", () => {
  it("never counts a rule with no checks as passed", () => {
    expect(ruleOutcome(rule("passed", 3))).toBe("passed");
    expect(ruleOutcome(rule("passed", 0))).toBe("not_triggered");
    expect(ruleOutcome(rule("failed", 1))).toBe("failed");
    expect(ruleOutcome(undefined)).toBe("not_in_scenario");
  });
});

describe("tallyResults", () => {
  it("counts not-triggered rules apart, failed first", () => {
    expect(tallyResults([rule("passed", 1), rule("passed", 0), rule("failed", 2)]).words).toBe(
      "1 failed · 1 passed · 1 not triggered",
    );
    expect(tallyResults([rule("passed", 1), rule("passed", 4)]).words).toBe("2 passed");
    expect(tallyResults([rule("passed", 0)]).words).toBe("1 not triggered");
    expect(tallyResults([]).words).toBe("0 passed");
  });

  it("matches the golden run of the tank's normal scenario", () => {
    const t = tallyResults((tankNormal as Trace).assertions);
    expect(t.failed).toBe(0);
    expect(t.passed + t.notTriggered).toBe((tankNormal as Trace).assertions.length);
    expect(t.notTriggered).toBe(
      (tankNormal as Trace).assertions.filter((a) => a.checks === 0).length,
    );
  });
});

describe("shortHash", () => {
  it("shortens a sha256 version and leaves short ids alone", () => {
    expect(shortHash(`sha256:${"ab".repeat(32)}`)).toBe("abababab…abab");
    expect(shortHash("abc")).toBe("abc");
  });
});
