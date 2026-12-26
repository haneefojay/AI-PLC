import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

import { BENCHMARK_DETAIL, MATCHED, publication } from "./fixtures/benchmark";
import { apiError, mockSignedOut } from "./fixtures/session";
import { mockWorkspace } from "./fixtures/workspace";

// `/benchmark` (frontend roadmap F7 and F11, design spec §19). The numbers here are invented for the
// test (fixtures/benchmark.ts): the page must repeat them as given, with their counts.

test("nothing published: an empty state and the method, and no number", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/benchmark");
  await expect(page.getByRole("heading", { name: "No benchmark result yet" })).toBeVisible();
  await expect(page.getByRole("region", { name: "How it is measured" })).toBeVisible();
  await expect(page.getByText(/ten percentage points/i)).toHaveCount(0);
  await expect(page.getByText(/%/)).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Benchmark" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1440, 1024, 390]) {
    test(`a published result at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: 900 });
      await mockWorkspace(page, { benchmark: [BENCHMARK_DETAIL] });
      await page.goto("/benchmark");

      // The held-out rate leads, with the visible one beside it, and both carry their counts.
      const agent = page.locator('[data-headline="repaired"]');
      await expect(agent).toContainText("7 of 9 · 77.8 %");
      await expect(agent).toContainText("8 of 9 · 88.9 %");
      await expect(page.locator('[data-headline="structured_text"]')).toContainText(
        "2 of 9 · 22.2 %",
      );
      await expect(page.getByText("One repeat: these numbers describe this run")).toBeVisible();
      await expect(page.getByText(/9 of 10 task repeats scored/)).toBeVisible();

      const stages = page.getByRole("table", { name: "Pass rates by stage" });
      await expect(stages.locator('[data-stage="first_answer"]')).toContainText("3 of 9 · 33.3 %");
      const changes = page.getByRole("table", { name: "Gained and lost between stages" });
      await expect(changes).toContainText("motor-latch#1, tank-cycle#1");
      await expect(changes).toContainText("tank-fill-once#1");
      const tasks = page.getByRole("table", { name: "Results per task" });
      await expect(tasks.getByRole("columnheader", { name: "Difficulty" })).toBeVisible();
      const motor = tasks.getByRole("button", { name: /Start and stop a motor/ });
      await motor.press("Enter");
      await expect(motor).toHaveAttribute("aria-expanded", "true");
      await expect(tasks.getByRole("table", { name: /Outcomes for motor-latch/ })).toContainText(
        "Did not compile",
      );
      await expect(page.getByText("Distributions are unavailable for this result.")).toBeVisible();
      await expect(tasks.locator('[data-task="wastewater-full-cycle"]')).toContainText(
        "Every repeat was dropped",
      );
      await expect(page.getByRole("region", { name: "Dropped repeats" })).toContainText(
        "wastewater-full-cycle#1: the spending limit was reached",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
    });
  }
}

test("an older result can be chosen", async ({ page }) => {
  const older = {
    ...BENCHMARK_DETAIL,
    id: "0b000000-0000-4000-8000-0000000000bb",
    published_at: "2026-12-10T12:00:00Z",
    summary: {
      ...BENCHMARK_DETAIL.summary,
      model: { ...BENCHMARK_DETAIL.summary.model, model: "older-model" },
    },
  };
  await mockWorkspace(page, { benchmark: [BENCHMARK_DETAIL, older] });
  await page.goto("/benchmark");
  await expect(page.getByText(/^example-model/)).toBeVisible();
  await page.getByRole("combobox", { name: "Result" }).click();
  await page.getByRole("option", { name: /older-model/ }).click();
  await expect(page.getByText(/^older-model/)).toBeVisible();
});

test("a failed load offers Retry", async ({ page }) => {
  await mockWorkspace(page);
  let down = true;
  await page.route("**/api/v1/benchmark/summaries", (route) =>
    down ? route.fulfill(apiError(503, "unavailable", "Not now.")) : route.fallback(),
  );
  await page.goto("/benchmark");
  await expect(page.getByText("Could not load the benchmark")).toBeVisible({ timeout: 15_000 });
  down = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "No benchmark result yet" })).toBeVisible();
});

test("it needs a session", async ({ page }) => {
  await mockSignedOut(page);
  await page.goto("/benchmark");
  await expect(page).toHaveURL("/sign-in?next=%2Fbenchmark");
});

async function chooseComparison(page: Page) {
  await page.getByRole("combobox", { name: "Compare with" }).click();
  await page.getByRole("option", { name: /second-model/ }).click();
}

async function compare(page: Page) {
  const left = publication(),
    right = publication(true);
  await mockWorkspace(page, { benchmark: [left, right] });
  await page.route("**/api/v1/benchmark/comparisons?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("left")).toBe(left.id);
    expect(params.get("right")).toBe(right.id);
    return route.fulfill({ json: MATCHED });
  });
  await page.goto("/benchmark");
  await chooseComparison(page);
  await expect(page.getByRole("table", { name: "Matched estimates" })).toBeVisible();
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1440, 1024, 390]) {
    test(`paired evaluation at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await compare(page);
      await expect(page.locator('[data-headline="change"]')).toContainText("+50.0 pp");
      const table = page.getByRole("table", { name: "Matched estimates" });
      const primary = table.getByRole("row").nth(1);
      await expect(primary).toContainText("After repair − First answer");
      await expect(primary).toContainText("+60.0 pp");
      await expect(primary).toContainText("+40.0 pp");
      await expect(primary).toContainText("-20.0 pp");
      await expect(primary).toContainText("[-33.3, 0.0]");
      await expect(
        page.getByRole("table", { name: "Distributions per scored repeat" }),
      ).toContainText("312");
      await expect(
        page.getByRole("table", { name: "Fault cases and failure reasons" }),
      ).toContainText("6 of 6 · 100 %");
      await expect(page.getByRole("table", { name: "Results per task" })).toContainText(
        "Reference plant",
      );
      expect(
        await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      expect(
        await page.locator("figure svg").evaluateAll((elements) =>
          elements.every((el) => {
            const svg = el as SVGSVGElement;
            const box = svg.getBBox();
            return box.x >= 0 && box.x + box.width <= svg.viewBox.baseVal.width + 1;
          }),
        ),
      ).toBe(true);
      await page.getByRole("combobox", { name: "Result" }).click();
      await page.getByRole("option", { name: /second-model/ }).click();
      await expect(table).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Dropped repeats" })).toContainText(
        "motor-latch#3",
      );
    });
  }
}

test("standalone figures and CSV downloads match the selected results", async ({ page }) => {
  await compare(page);
  async function download(name: RegExp) {
    const result = page.waitForEvent("download");
    await page.getByRole("button", { name }).click();
    const file = await result;
    return readFile(await file.path(), "utf8");
  }
  const csv = await download(/Task CSV/);
  expect(csv.trim().split("\n")).toHaveLength(25);
  expect(csv).toContain("motor-latch,1,reference_plant,motor-start-stop,1,first_answer");
  const paired = await download(/Comparison CSV/);
  expect(paired).toContain("held_out,repaired_minus_first_answer,pp,60,0,100,40,0,");
  for (const chart of [/Download Pass rates/, /Download Effort/, /Download Matched change/]) {
    const svg = await download(chart);
    expect(svg).toContain("example-model");
    expect(svg).not.toMatch(/NaN|Infinity|aria-hidden|class=/);
    expect(
      await page.evaluate((text) => {
        const doc = new DOMParser().parseFromString(text, "image/svg+xml");
        return (
          doc.documentElement.namespaceURI === "http://www.w3.org/2000/svg" &&
          !!doc.querySelector("title") &&
          !doc.querySelector("parsererror")
        );
      }, svg),
    ).toBe(true);
  }
});

for (const status of [404, 409]) {
  test(`comparison ${status} keeps the primary result usable`, async ({ page }) => {
    await mockWorkspace(page, { benchmark: [publication(), publication(true)] });
    await page.route("**/api/v1/benchmark/comparisons?*", (route) =>
      route.fulfill(
        apiError(status, status === 409 ? "conflict" : "not_found", "No matching result."),
      ),
    );
    await page.goto("/benchmark");
    await chooseComparison(page);
    await expect(page.getByText(/Choose another result/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Comparison CSV" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Task CSV" })).toBeVisible();
    await page.getByRole("combobox", { name: "Compare with" }).click();
    await page.getByRole("option", { name: "No comparison" }).click();
    await expect(page.getByText(/Choose another result/)).toHaveCount(0);
  });
}

test("cached results remain readable offline", async ({ page, context }) => {
  await compare(page);
  await context.setOffline(true);
  await expect(page.getByText(/Offline. Showing the saved list/)).toBeVisible();
  await expect(page.getByRole("table", { name: "Matched estimates" })).toBeVisible();
});

test("a pending comparison keeps the full result and clears on a new selection", async ({
  page,
}) => {
  await mockWorkspace(page, { benchmark: [publication(), publication(true)] });
  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/benchmark/comparisons?*", async (route) => {
    await paused;
    await route.fulfill({ json: MATCHED });
  });
  await page.goto("/benchmark");
  await chooseComparison(page);
  try {
    await expect(page.getByLabel("Loading comparison")).toBeVisible();
    await expect(page.getByRole("button", { name: "Task CSV" })).toBeVisible();
    await page.getByRole("combobox", { name: "Compare with" }).click();
    await page.getByRole("option", { name: "No comparison" }).click();
  } finally {
    release();
  }
  await expect(page.getByRole("region", { name: "Matched configurations" })).toHaveCount(0);
});

test("repeat exclusions and checks stay attached to the correct task", async ({ page }) => {
  await mockWorkspace(page, { benchmark: [publication(true)] });
  await page.goto("/benchmark");
  const task = page.getByRole("button", { name: /Start and stop a motor/ });
  await task.press("Space");
  await expect(page.getByText("Repeat 3 dropped · worker lost")).toBeVisible();
  await task.press("Space");
  await expect(task).toBeFocused();
  await expect(page.getByText("Repeat 3 dropped · worker lost")).toHaveCount(0);
  await page.getByRole("button", { name: /Full automatic treatment cycle/ }).click();
  await expect(
    page.getByRole("table", { name: "Outcomes for wastewater-full-cycle repeat 3" }),
  ).toContainText("Failed a check A2");
});
