import type { CompileResult, Diagnostic } from "@aiplc/ts-contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

import clean from "../../../e2e/fixtures/compile/clean.json";
import eof from "../../../e2e/fixtures/compile/eof.json";
import mixed from "../../../e2e/fixtures/compile/mixed.json";
import rateLimited from "../../../e2e/fixtures/compile/rate-limited.json";
import timeout from "../../../e2e/fixtures/compile/timeout.json";
import tooLarge from "../../../e2e/fixtures/compile/too-large.json";
import unavailable from "../../../e2e/fixtures/compile/unavailable.json";
import warning from "../../../e2e/fixtures/compile/warning.json";
import { ProblemsList, ResultStamp, type ProblemsListProps } from "./problems-list";
import type { CompileOutcome } from "./use-compile";

const FINISHED_AT = new Date(2026, 11, 17, 10, 14, 7).getTime();

function outcome(fixture: { source: string; response: unknown }): CompileOutcome {
  return {
    result: fixture.response as CompileResult,
    source: fixture.source,
    finishedAt: FINISHED_AT,
  };
}

/** An ApiError built the way the client builds it, from a recorded real response. */
function recordedError(fixture: {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}) {
  return ApiError.fromResponse(
    new Response(null, { status: fixture.status, headers: fixture.headers }),
    fixture.body,
  );
}

function renderList(props: Partial<ProblemsListProps> = {}) {
  const onSelectProblem = vi.fn();
  const onRetry = vi.fn();
  render(
    <ProblemsList
      outcome={null}
      failure={null}
      compiling={false}
      elapsedMs={0}
      stale={false}
      empty={false}
      online
      rateLimitSecondsLeft={0}
      autoCompile
      sourceBytes={600}
      fileName="tank_fill.st"
      onSelectProblem={onSelectProblem}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onSelectProblem, onRetry };
}

describe("ProblemsList states", () => {
  it("nothing compiled", () => {
    renderList({ empty: true });
    expect(
      screen.getByText(
        "Nothing compiled yet. Problems from the compiler appear here, linked to their lines.",
      ),
    ).toBeInTheDocument();
  });

  it("not compiled since load", () => {
    renderList();
    expect(
      screen.getByText("Not compiled yet. Press Compile (Ctrl B), or pause typing for 1.5 s."),
    ).toBeInTheDocument();
  });

  it("not compiled, with compile-when-paused off", () => {
    renderList({ autoCompile: false });
    expect(screen.getByText("Not compiled yet. Press Compile (Ctrl B).")).toBeInTheDocument();
  });

  it("clean", () => {
    renderList({ outcome: outcome(clean) });
    expect(screen.getByText("No problems.")).toBeInTheDocument();
    expect(screen.getByTestId("problems-clean")).toHaveTextContent(
      /Compiled tank_fill\.st with strucpp 1\.0\.0 in \d\.\d s\./,
    );
  });

  it("errors and warnings: compiler order, messages unchanged, icon and word", () => {
    renderList({ outcome: outcome(mixed) });
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent("Error");
    expect(options[0]).toHaveTextContent("Undeclared variable 'T2_HIHG'");
    expect(options[0]).toHaveTextContent("Ln 17, Col 30");
    expect(options[1]).toHaveTextContent("Warning");
    expect(options[1]).toHaveTextContent("Implicit narrowing conversion from INT to BOOL");
    expect(options[1]).toHaveTextContent("Ln 18, Col 14");
    expect(options[0].querySelector("svg")).not.toBeNull();
    expect(screen.queryByText("Warnings do not stop the program from compiling.")).toBeNull();
  });

  it("warnings only", () => {
    renderList({ outcome: outcome(warning) });
    expect(
      screen.getByText("Warnings do not stop the program from compiling."),
    ).toBeInTheDocument();
  });

  it("end of file", () => {
    renderList({ outcome: outcome(eof) });
    const [row] = screen.getAllByRole("option");
    expect(row).toHaveTextContent("Expected `END_PROGRAM`, found `EOF`.");
    expect(row).toHaveTextContent("End of file");
    expect(
      screen.getByText(
        "The compiler gave no line for this error. It is shown at the end of the file.",
      ),
    ).toBeInTheDocument();
  });

  it("stale while typing: says when the result is from, list dimmed", () => {
    renderList({ outcome: outcome(mixed), stale: true });
    expect(
      screen.getByText("Edited after the compile at 10:14:07. It compiles again when you pause."),
    ).toBeInTheDocument();
    expect(screen.getByRole("listbox").parentElement).toHaveClass("opacity-60");
  });

  it("compiling: typing is not blocked", () => {
    renderList({ outcome: outcome(mixed), stale: true, compiling: true, elapsedMs: 1240 });
    expect(
      screen.getByText("Compiling with strucpp 1.0.0 · 1.2 s. Typing is not blocked."),
    ).toBeInTheDocument();
  });

  it("rate limited: countdown banner and the previous list", () => {
    const error = recordedError(rateLimited);
    expect(error.retryAfterSeconds).toBe(59);
    renderList({
      outcome: outcome(mixed),
      failure: { error, source: mixed.source, at: FINISHED_AT + 1 },
      rateLimitSecondsLeft: 24,
    });
    expect(screen.getByText(/Compile limit reached\./)).toBeInTheDocument();
    expect(screen.getByText("24 s")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it.each([
    [
      "unavailable (503)",
      unavailable,
      "The compiler is unavailable",
      "service_unavailable (HTTP 503)",
    ],
    ["timeout (504)", timeout, "The compile timed out after 10 s", "timeout (HTTP 504)"],
  ])("%s: error state with Retry and the request id", async (_label, fixture, title, code) => {
    const error = recordedError(fixture);
    const { onRetry } = renderList({ failure: { error, source: clean.source, at: FINISHED_AT } });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(code);
    expect(alert).toHaveTextContent(fixture.body.error.request_id);
    expect(
      screen.getByText("Your program is kept in this browser; nothing was lost."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("too large (413): not retryable", () => {
    const error = recordedError(tooLarge);
    renderList({ failure: { error, source: "", at: FINISHED_AT }, sourceBytes: 70_100 });
    expect(screen.getByRole("alert")).toHaveTextContent("Program is over 64 KiB (68 KiB)");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("offline: previous list with its time", () => {
    renderList({ outcome: outcome(mixed), online: false });
    expect(
      screen.getByText(
        "Offline. Compiling resumes when you are back online; the problems below are from 10:14:07.",
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("read-only example", () => {
    renderList({ readOnly: true, outcome: null });
    expect(
      screen.getByText("Examples are not compiled until you edit a copy."),
    ).toBeInTheDocument();
  });
});

describe("ProblemsList interaction", () => {
  it("moves to a problem on click", async () => {
    const { onSelectProblem } = renderList({ outcome: outcome(mixed) });
    await userEvent.click(screen.getByText("Implicit narrowing conversion from INT to BOOL"));
    expect(onSelectProblem).toHaveBeenCalledWith((mixed.response.diagnostics as Diagnostic[])[1]);
  });

  it("is keyboard navigable: arrows, Home, End, Enter", async () => {
    const { onSelectProblem } = renderList({ outcome: outcome(mixed) });
    const list = screen.getByRole("listbox");
    list.focus();
    const options = screen.getAllByRole("option");
    expect(list).toHaveAttribute("aria-activedescendant", options[0].id);
    await userEvent.keyboard("{ArrowDown}");
    expect(list).toHaveAttribute("aria-activedescendant", options[1].id);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    expect(onSelectProblem).toHaveBeenLastCalledWith(
      (mixed.response.diagnostics as Diagnostic[])[1],
    );
    await userEvent.keyboard("{Home}{Enter}");
    expect(onSelectProblem).toHaveBeenLastCalledWith(
      (mixed.response.diagnostics as Diagnostic[])[0],
    );
  });

  it("announces each result politely", async () => {
    renderList({ outcome: outcome(mixed) });
    await waitFor(() =>
      expect(screen.getByText("Compile failed with 1 error and 1 warning")).toBeInTheDocument(),
    );
  });
});

describe("ResultStamp", () => {
  it("names the compiler, duration and time of the result", () => {
    render(<ResultStamp outcome={outcome(mixed)} />);
    expect(screen.getByText(/strucpp 1\.0\.0 · \d\.\d s · 10:14:07/)).toBeInTheDocument();
  });
});
