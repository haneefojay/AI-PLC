import type { Run, RunReport, Usage } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import failedReport from "../../../e2e/fixtures/runs/failed-report.json";
import failedRun from "../../../e2e/fixtures/runs/failed-run.json";
import passedReport from "../../../e2e/fixtures/runs/passed-report.json";
import { faultsCovered, judgedStatus, resultsFromReport, resultWords } from "./assertion-results";
import { EMPTY_LIVE_RUN, type LiveRun, mergeEvents } from "./live-run";
import {
  defaultScenario,
  failureAnnouncement,
  hasRealTimes,
  mergeLive,
  manualPlantId,
  politeAnnouncement,
  runDisabledReason,
  statusWords,
  timeLeftWords,
} from "./run-view";
import { timelineSteps } from "./stage-timeline";

const RUN = failedRun as Run;
const FAILED = failedReport as unknown as RunReport;
const PASSED = passedReport as unknown as RunReport;
const active = (patch: Partial<Run>): Run => ({
  ...RUN,
  failure_category: null,
  finished_at: null,
  scenarios_done: 0,
  ...patch,
});
const usage = (patch: Partial<Usage["runs"]> = {}): Usage =>
  ({
    runs: {
      day: "2026-12-21",
      used_today: 3,
      daily_limit: 50,
      remaining_today: 47,
      active: 0,
      concurrent_limit: 1,
      long_active: 0,
      long_concurrent_limit: 1,
      resets_at: "2026-12-22T00:00:00Z",
      ...patch,
    },
  }) as Usage;
const READY = {
  online: true,
  plantId: "motor-start-stop",
  emailVerified: true,
  usage: usage(),
  sourceEmpty: false,
  draftReady: true,
  refused: null,
};

describe("manualPlantId", () => {
  const plants = [{ id: "motor-start-stop" }, { id: "tank-fill-drain" }];
  const bench: Run = {
    ...RUN,
    mode: "agent",
    plant_id: "spec-bench",
    verification_level: "specification",
  };
  it("keeps a latest spec-bench run out of manual plant selection", () => {
    const plantId = manualPlantId(null, bench, plants);
    expect(plantId).toBeNull();
    expect(runDisabledReason({ ...READY, plantId })).toBe("Choose a plant");
  });
  it("only uses a browser choice or latest run from the loaded list", () => {
    expect(manualPlantId(null, RUN, plants)).toBe("motor-start-stop");
    expect(manualPlantId("tank-fill-drain", bench, plants)).toBe("tank-fill-drain");
    expect(manualPlantId("missing", bench, plants)).toBeNull();
    expect(manualPlantId(null, RUN, undefined)).toBeNull();
  });
});

describe("plants with real process times", () => {
  it("are found by the plant they stand for", () => {
    const plants = [
      { id: "wastewater-rig", rig_time_of: "wastewater-sbr" },
      { id: "wastewater-sbr", rig_time_of: null },
    ];
    expect(hasRealTimes("wastewater-rig", plants)).toBe(true);
    expect(hasRealTimes("wastewater-sbr", plants)).toBe(false);
    expect(hasRealTimes(null, plants)).toBe(false);
  });
  it("have a limit of their own", () => {
    const plantId = "wastewater-rig";
    const other = usage({ active: 1 });
    expect(runDisabledReason({ ...READY, plantId, long: true, usage: other })).toBeNull();
    const long = usage({ long_active: 1 });
    expect(runDisabledReason({ ...READY, plantId, long: true, usage: long })).toBe(
      "A long run is already active",
    );
    expect(runDisabledReason({ ...READY, usage: long })).toBeNull();
  });
  it.each([
    [4230, 0, "about 71 min left"],
    [4230, 600, "about 61 min left"],
    [59, 0, "about 1 min left"],
    [10, 400, "about 1 min left"],
  ])("say the time left: %i s after %i s", (estimate, since, words) => {
    expect(timeLeftWords(estimate, since)).toBe(words);
  });
});

describe("runDisabledReason", () => {
  it("allows a run when nothing stands in the way", () => {
    expect(runDisabledReason(READY)).toBeNull();
    // Unknown usage never blocks: the API decides.
    expect(runDisabledReason({ ...READY, usage: undefined })).toBeNull();
  });
  it.each([
    [{ online: false }, "Offline"],
    [{ plantId: null }, "Choose a plant"],
    [{ emailVerified: false }, "Verify your email to start runs"],
    [{ usage: usage({ active: 1 }) }, "A run is already active"],
    [{ sourceEmpty: true }, "Write a program first"],
    [{ refused: "A run is already active" }, "A run is already active"],
  ])("%o gives its reason", (patch, reason) => {
    expect(runDisabledReason({ ...READY, ...patch })).toBe(reason);
  });
  it("says when the daily limit resets", () => {
    expect(runDisabledReason({ ...READY, usage: usage({ remaining_today: 0 }) })).toMatch(
      /^Daily limit reached · next run at \d\d:\d\d$/,
    );
  });
});

describe("mergeLive", () => {
  const live = {
    ...EMPTY_LIVE_RUN,
    status: "simulating",
    scenarios: [
      { id: "normal", state: "passed", total: 3 },
      { id: "estop-mid-run", state: "running", total: 3 },
    ],
  } as unknown as LiveRun;
  it("starts round two at zero while a manual reconnect retains stored progress", () => {
    const cached = active({ status: "simulating", scenarios_done: 2, current_scenario: "stale" });
    const ts = RUN.created_at;
    const manual = mergeEvents(EMPTY_LIVE_RUN, [
      { type: "stage_changed", ts, seq: 1, status: "simulating" },
    ]).state;
    expect(mergeLive(cached, manual)).toMatchObject({
      scenarios_done: 2,
      current_scenario: "stale",
    });
    expect(statusWords(mergeLive(cached, manual))).toBe("Simulating 3 of 3");
    const agent = mergeEvents(EMPTY_LIVE_RUN, [
      { type: "round_started", ts, seq: 1, round: 2 },
      { type: "stage_changed", ts, seq: 2, status: "simulating" },
    ]).state;
    const restarted = mergeLive({ ...cached, mode: "agent" }, agent);
    expect(restarted).toMatchObject({ scenarios_done: 0, current_scenario: null });
    expect(statusWords(restarted)).toBe("Simulating 1 of 3");
  });

  it("shows the stream's newer stage and progress", () => {
    const run = mergeLive(active({ status: "compiling" }), live);
    expect(run).toMatchObject({
      status: "simulating",
      scenarios_done: 1,
      current_scenario: "estop-mid-run",
    });
  });
  it("shows the outcome at once, while the stored run is read again", () => {
    const ended = { ...live, status: "cancelled", completed: true, failureCategory: "cancelled" };
    const run = mergeLive(active({ status: "simulating" }), ended as unknown as LiveRun);
    expect(run).toMatchObject({ status: "cancelled", failure_category: "cancelled" });
  });
  it("never lets the stream override a finished run", () => {
    expect(mergeLive(RUN, live)).toBe(RUN);
  });
});

describe("words", () => {
  it("announces stages and the first failure", () => {
    expect(politeAnnouncement(active({ status: "queued", queue_position: 2 }))).toBe(
      "Run queued, position 2",
    );
    expect(
      politeAnnouncement(
        active({ status: "simulating", scenarios_done: 1, current_scenario: "estop-mid-run" }),
      ),
    ).toBe("Simulating scenario 2 of 3: estop-mid-run");
    expect(failureAnnouncement(FAILED)).toMatch(/^Run failed: A2, .*, in normal$/);
    expect(failureAnnouncement(PASSED)).toBeNull();
  });
  it("names the state in the status bar", () => {
    expect(statusWords(active({ status: "simulating", scenarios_done: 1 }))).toBe(
      "Simulating 2 of 3",
    );
    expect(statusWords(RUN)).toMatch(/^Failed \d\d:\d\d$/);
    expect(statusWords({ ...RUN, status: "error" })).toMatch(/^Could not verify/);
    expect(statusWords({ ...RUN, failure_category: "compile_error" })).toMatch(/^Did not compile/);
  });
  it("opens the dock on the first failed scenario", () => {
    const ids = ["normal", "estop-mid-run", "feedback-lost"];
    expect(defaultScenario(ids, EMPTY_LIVE_RUN, FAILED)).toBe("normal");
    expect(defaultScenario(ids, EMPTY_LIVE_RUN, PASSED)).toBe("normal");
  });
});

describe("assertion results", () => {
  it("never calls a rule with 0 checks passed", () => {
    expect(judgedStatus({ status: "passed", checks: 0 })).toBe("not_triggered");
    expect(judgedStatus({ status: "passed", checks: 1 })).toBe("passed");
    expect(judgedStatus({ status: "failed", checks: 0 })).toBe("failed");
  });
  it("summarises the recorded failed run", () => {
    const results = resultsFromReport(FAILED);
    const words = (id: string) => resultWords(results.get(id), 3, false).words;
    expect(words("A1")).toBe("Passed in 3 of 3");
    expect(words("A2")).toBe("Failed in 2 of 3");
    expect(words("A6")).toBe("Not triggered");
  });
  it("distinguishes pending from not run", () => {
    expect(resultWords(undefined, 3, true).words).toBe("Pending");
    expect(resultWords(undefined, 3, false).words).toBe("Not run");
  });
});

describe("timelineSteps", () => {
  const states = (run: Run) => timelineSteps(run).map((s) => s.state);
  it("marks done, current and pending while active", () => {
    expect(states(active({ status: "simulating" }))).toEqual([
      "done",
      "done",
      "current",
      "pending",
    ]);
  });
  it("marks what a compile error never reached", () => {
    const run = { ...RUN, failure_category: "compile_error", scenarios_done: 0 } as Run;
    expect(states(run)).toEqual(["done", "done", "skipped", "skipped"]);
  });
  it("marks a run cancelled in the queue", () => {
    const run = { ...RUN, status: "cancelled", started_at: null, scenarios_done: 0 } as Run;
    expect(states(run)).toEqual(["done", "skipped", "skipped", "skipped"]);
  });
});

describe("faultsCovered", () => {
  it("counts only the scenarios that ran", () => {
    expect(faultsCovered(FAILED)).toEqual(["estop-mid-run", "motor-seized"]);
    const stopped = {
      ...FAILED,
      scenarios: FAILED.scenarios.map((s, i) => (i === 2 ? { ...s, outcome: "not_run" } : s)),
    } as RunReport;
    expect(faultsCovered(stopped)).toEqual(["estop-mid-run"]);
  });
});
