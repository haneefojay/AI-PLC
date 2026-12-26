import { render, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { BENCHMARK, publication } from "../../../e2e/fixtures/benchmark";
import { Distributions } from "./distributions";

it("keeps a constant distribution finite and exposes quartiles in the table", () => {
  const summary = publication().summary;
  summary.statistics!.distributions.agent_seconds = {
    minimum: 8,
    q1: 12,
    median: 18.5,
    q3: 21,
    maximum: 42,
  };
  const { container } = render(<Distributions summary={summary} context="Two tasks" />);
  expect(container.querySelector("svg")!.outerHTML).not.toMatch(/NaN|Infinity/);
  expect(screen.getByRole("table")).toHaveTextContent("18.5");
  expect(screen.getByRole("table")).toHaveTextContent("Baseline cost (USD)");
  expect(screen.getByRole("table")).toHaveTextContent("0.02");
});

it("offers no distribution export for legacy summaries", () => {
  render(<Distributions summary={BENCHMARK} context="Legacy" />);
  expect(screen.getByText(/distributions are unavailable/i)).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});
