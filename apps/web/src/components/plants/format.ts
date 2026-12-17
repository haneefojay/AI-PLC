import type { AssertionResult } from "@aiplc/ts-contracts";

/** A version hash shortened for display ("3f9a1c2e…b7d0"); the full hash goes in a title. */
export function shortHash(hash: string): string {
  const hex = hash.replace(/^sha256:/, "");
  return hex.length > 14 ? `${hex.slice(0, 8)}…${hex.slice(-4)}` : hex;
}

/** How a rule came out in a trace (design spec §11.6). */
export type RuleOutcome = "failed" | "passed" | "not_triggered" | "not_in_scenario";

/**
 * A rule with no checks was never exercised, so it proved nothing: it is "not triggered", never
 * a pass. A rule with no result was limited to other scenarios.
 */
export function ruleOutcome(result: AssertionResult | undefined): RuleOutcome {
  if (!result) return "not_in_scenario";
  if (result.status === "failed") return "failed";
  return result.checks > 0 ? "passed" : "not_triggered";
}

export interface Tally {
  failed: number;
  passed: number;
  notTriggered: number;
  /** "1 failed · 7 passed · 2 not triggered": failed first, zero counts left out. */
  words: string;
}

export function tallyResults(results: readonly AssertionResult[]): Tally {
  let failed = 0;
  let passed = 0;
  let notTriggered = 0;
  for (const r of results) {
    const outcome = ruleOutcome(r);
    if (outcome === "failed") failed++;
    else if (outcome === "passed") passed++;
    else notTriggered++;
  }
  const words = [
    failed ? `${failed} failed` : null,
    passed || (!failed && !notTriggered) ? `${passed} passed` : null,
    notTriggered ? `${notTriggered} not triggered` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { failed, passed, notTriggered, words };
}
