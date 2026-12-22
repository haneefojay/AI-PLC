import type { PlantSummary, Run } from "@aiplc/ts-contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import plants from "../../../e2e/fixtures/plants/plants.json";
import failedRun from "../../../e2e/fixtures/runs/failed-run.json";
import { TooltipProvider } from "@/components/ui/tooltip";

import { RunBar, type RunAction } from "./run-bar";

const RUN = failedRun as Run;
const show = (action: RunAction, run: Run | null = null) =>
  render(
    <TooltipProvider>
      <RunBar
        plants={plants.items as unknown as PlantSummary[]}
        plantId="motor-start-stop"
        onPlantChange={() => {}}
        plantLocked={false}
        run={run}
        action={action}
      />
    </TooltipProvider>,
  );
const run = (disabledReason: string | null, onRun = vi.fn()): RunAction => ({
  kind: "run",
  disabledReason,
  tooltip: "Verify",
  onRun,
});

describe("RunBar", () => {
  it("runs on click when ready", async () => {
    const onRun = vi.fn();
    show(run(null, onRun));
    expect(screen.getByText("No run yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it.each(["Choose a plant", "Daily limit reached · next run at 01:00", "A run is already active"])(
    "shows why it cannot run: %s",
    async (reason) => {
      const onRun = vi.fn();
      show(run(reason, onRun));
      expect(screen.getByText(reason)).toBeVisible();
      expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
      expect(onRun).not.toHaveBeenCalled();
    },
  );

  it("replaces Run with Stop run while active, and shows the queue position", async () => {
    const onStop = vi.fn();
    show(
      { kind: "stop", onStop },
      { ...RUN, status: "queued", failure_category: null, queue_position: 2, started_at: null },
    );
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(screen.getByRole("list", { name: "Run stages" })).toHaveTextContent("position 2");
    await userEvent.click(screen.getByRole("button", { name: "Stop run" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("cannot be pressed twice while starting or stopping", () => {
    const { unmount } = show({ kind: "starting" });
    expect(screen.getByRole("button", { name: /Starting/ })).toBeDisabled();
    unmount();
    show({ kind: "stopping" }, { ...RUN, status: "simulating" });
    expect(screen.getByRole("button", { name: /Stopping/ })).toBeDisabled();
  });

  it("offers no action on an archived project", () => {
    show({ kind: "none" });
    expect(screen.queryByRole("button", { name: /Run|Stop/ })).toBeNull();
  });

  it("ends the timeline with the outcome", () => {
    show(run(null), RUN);
    expect(screen.getByRole("list", { name: "Run stages" })).toHaveTextContent("Failed");
  });
});
