import type { RunReport } from "@aiplc/ts-contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import failedReport from "../../../e2e/fixtures/runs/failed-report.json";
import passedReport from "../../../e2e/fixtures/runs/passed-report.json";
import { VerificationReport } from "./verification-report";

const FAILED = failedReport as unknown as RunReport;
const PASSED = passedReport as unknown as RunReport;

/** Nothing was simulated: every scenario not run. */
function unfinished(patch: Partial<RunReport>): RunReport {
  return {
    ...FAILED,
    summary: {
      scenarios_total: 3,
      scenarios_passed: 0,
      scenarios_not_run: 3,
      assertions_checked: 0,
      assertions_failed: 0,
    },
    scenarios: FAILED.scenarios.map((s) => ({
      ...s,
      outcome: "not_run",
      trace_sha256: null,
      assertions: [],
    })),
    ...patch,
  };
}

const COMPILE_ERROR = unfinished({
  status: "failed",
  failure_category: "compile_error",
  compile: {
    ok: false,
    diagnostics: [
      { severity: "error", line: 12, column: 3, message: "Undefined variable 'MOTR'", code: null },
    ],
  } as unknown as RunReport["compile"],
});

const show = (report: RunReport, props = {}) =>
  render(<VerificationReport report={report} timeLimitSeconds={262} {...props} />);
const successMarks = (el: HTMLElement) => el.querySelectorAll('[class*="success"]').length;

describe("VerificationReport", () => {
  it("identifies the confirmed model and discloses the level 2 limitation", () => {
    const limit = "A shared misunderstanding can pass these checks.";
    show({ ...PASSED, verification_level: "composed_plant", verification_limit: limit });
    expect(screen.getByText(limit)).toBeVisible();
    expect(screen.getByText(/Every assertion and safety rule passed/)).toHaveTextContent(
      "confirmed composed plant, level 2",
    );
  });

  it("explains budget exhaustion before generation without a version or hash", () => {
    show(unfinished({ status: "error", failure_category: "budget_exhausted", program: null }));
    expect(screen.getByText(/^No program was generated/, { selector: "header p" })).toBeVisible();
    expect(screen.getByText("No program was generated.")).toBeVisible();
    expect(screen.queryByText("Program hash")).not.toBeInTheDocument();
  });

  it("states a pass, its level and what was never exercised", () => {
    show(PASSED);
    expect(screen.getByText("Passed", { selector: "header *" })).toBeInTheDocument();
    expect(
      screen.getByText(/^Every assertion and safety rule passed in all 3 scenarios against/),
    ).toHaveTextContent("reference plant, level 3");
  });

  it.each([
    ["failed", FAILED, "Failed", "2 assertions failed in 3 of 3 scenarios."],
    [
      "compile_error",
      COMPILE_ERROR,
      "Did not compile",
      "The program did not compile. No scenario was run.",
    ],
    [
      "cancelled",
      unfinished({ status: "cancelled", failure_category: "cancelled" }),
      "Cancelled",
      "Stopped before it finished. Nothing is concluded about the program.",
    ],
    [
      "timed_out",
      unfinished({ status: "timed_out" }),
      "Timed out",
      "Reached its 04:22 limit. Nothing is concluded about the program.",
    ],
    [
      "error",
      unfinished({ status: "error", failure_category: "internal" }),
      "Could not verify",
      "Zoralogic could not finish this verification. Nothing is concluded about the program.",
    ],
  ] as const)(
    "%s: says so, and its summary is never success-coloured",
    (_, report, badge, line) => {
      const { container } = show(report);
      const header = container.querySelector("header")!;
      expect(within(header).getByText(badge)).toBeInTheDocument();
      expect(within(header).getByText(line)).toBeInTheDocument();
      expect(successMarks(header)).toBe(0);
    },
  );

  it("shows no success anywhere when nothing was simulated", () => {
    const { container } = show(COMPILE_ERROR);
    expect(successMarks(container)).toBe(0);
    expect(screen.getByText(/Undefined variable 'MOTR'/)).toBeInTheDocument();
    expect(screen.getAllByText("Not run").length).toBeGreaterThanOrEqual(3);
  });

  it("says where a scenario starts, only when that is not the plant's rest state", () => {
    const [first, ...rest] = PASSED.scenarios;
    const initial = { inputs: { MODE_SEL: true }, levels_l: { T2: 6.5 } };
    show({ ...PASSED, scenarios: [{ ...first!, initial }, ...rest] });
    expect(screen.getAllByText(/^Starts with/)).toHaveLength(1);
    expect(screen.getByText("MODE_SEL = true, T2 at 6.5 L")).toBeVisible();
  });

  it("always carries the draft label", () => {
    for (const report of [PASSED, FAILED, COMPILE_ERROR]) {
      const { unmount } = show(report);
      expect(screen.getByText("Draft — requires engineer review")).toBeInTheDocument();
      unmount();
    }
  });

  it("shows a rule with 0 checks as not triggered, without the success colour", () => {
    const { container } = show(PASSED);
    const rows = container.querySelectorAll('li[data-status="not_triggered"]');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toHaveTextContent("Not triggered");
      expect(row).toHaveTextContent("0 checks");
      expect(successMarks(row as HTMLElement)).toBe(0);
    }
  });

  it("keeps the colour of passed and failed marks", () => {
    const { container } = show(FAILED);
    const mark = (s: string) => container.querySelector(`li[data-status="${s}"] [data-status]`);
    expect(mark("failed")).toHaveClass("text-danger-text", "text-label-md");
    expect(mark("passed")).toHaveClass("text-success-text", "text-label-md");
  });

  it("links a failure window to the trace", async () => {
    const onShowInTrace = vi.fn();
    show(FAILED, { onShowInTrace });
    await userEvent.click(screen.getAllByRole("button", { name: /Show in trace/ })[0]);
    expect(onShowInTrace).toHaveBeenCalledWith({ scenario: "normal", startMs: 2000, endMs: 4050 });
  });

  it("lists safety rules as fixed, and the full provenance", () => {
    show(FAILED);
    expect(screen.getAllByText(/Safety rule: fixed/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(failedReport.program.sha256).length).toBeGreaterThan(0);
    expect(screen.getAllByText(FAILED.plant.version).length).toBeGreaterThan(0);
  });
});
