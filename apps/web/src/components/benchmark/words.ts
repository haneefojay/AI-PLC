import type { BenchmarkPart, BenchmarkRate, BenchmarkStage } from "@aiplc/ts-contracts";

/** The words of the benchmark page (design spec §16.4, docs/specs/benchmark.md §3 and §4). */

export const STAGE_WORDS: Record<BenchmarkStage, { name: string; what: string }> = {
  first_answer: {
    name: "First answer",
    what: "The agent's first ladder, as the model wrote it.",
  },
  validated: {
    name: "Valid ladder",
    what: "After at most three corrections of a ladder that the validator refused.",
  },
  repaired: {
    name: "After repair",
    what: "The agent's final program, repaired from what the simulation found.",
  },
  structured_text: {
    name: "Plain Structured Text",
    what: "The baseline: one answer in Structured Text, with no correction.",
  },
};

export const REASON_WORDS: Record<NonNullable<BenchmarkPart["reason"]>, string> = {
  refused_format: "No usable program",
  compile_error: "Did not compile",
  safety_rule: "Broke a safety rule",
  failed_check: "Failed a check",
};

const DROP_WORDS: Record<string, string> = {
  budget_exhausted: "the spending limit was reached",
  versions_changed: "the tools changed during the benchmark",
};

export function dropWords(reason: string): string {
  return DROP_WORDS[reason] ?? (reason.replace(/_/g, " ") || "no cause was recorded");
}

/** "6 of 10 · 60 %": a percentage never stands without its counts. */
export function rateWords(rate: BenchmarkRate): string {
  if (rate.rate === null || rate.rate === undefined) return "Nothing counted";
  return `${rate.passed} of ${rate.total} · ${percent(rate.rate)}`;
}

export function percent(rate: number): string {
  return `${Math.round(rate * 100)} %`;
}

export function usd(amount: number | string): string {
  return `US$${Number(amount).toFixed(2)}`;
}
