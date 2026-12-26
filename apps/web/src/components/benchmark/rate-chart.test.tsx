import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BENCHMARK } from "../../../e2e/fixtures/benchmark";

import { RateChart } from "./rate-chart";
import { dropWords, rateWords } from "./words";

describe("benchmark words", () => {
  it("never states a percentage without its counts", () => {
    expect(rateWords({ passed: 2, total: 3, rate: 2 / 3 })).toBe("2 of 3 · 66.7 %");
    expect(rateWords({ passed: 0, total: 9, rate: 0 })).toBe("0 of 9 · 0 %");
    expect(rateWords({ passed: 0, total: 0, rate: null })).toBe("Nothing counted");
  });

  it("puts a cause it does not know into plain words", () => {
    expect(dropWords("budget_exhausted")).toBe("the spending limit was reached");
    expect(dropWords("worker_lost")).toBe("worker lost");
    expect(dropWords("")).toBe("no cause was recorded");
  });
});

describe("RateChart", () => {
  it("draws every rate with its counts, for sighted readers only", () => {
    const { container } = render(<RateChart summary={BENCHMARK} context="Test run" />);
    const chart = container.querySelector("figure > div > svg")!;
    // The same numbers are in the data table beside it.
    expect(chart).toHaveAttribute("aria-hidden", "true");
    for (const s of BENCHMARK.stages) {
      expect(chart).toHaveTextContent(rateWords(s.held_out));
      expect(chart).toHaveTextContent(rateWords(s.visible));
    }
  });
});
