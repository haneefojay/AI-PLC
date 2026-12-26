import { expect, test } from "@playwright/test";

import { BENCHMARK_DETAIL } from "./fixtures/benchmark";
import { apiError, mockSignedOut } from "./fixtures/session";
import { mockWorkspace } from "./fixtures/workspace";

// `/benchmark` (frontend roadmap F7, design spec §16.4). The numbers here are invented for the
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
      await expect(agent).toContainText("7 of 9 · 78 %");
      await expect(agent).toContainText("8 of 9 · 89 %");
      await expect(page.locator('[data-headline="structured_text"]')).toContainText(
        "2 of 9 · 22 %",
      );
      await expect(page.getByText("One repeat: these numbers describe this run")).toBeVisible();
      await expect(page.getByText(/9 of 10 task repeats scored/)).toBeVisible();

      const stages = page.getByRole("table", { name: "Pass rates by stage" });
      await expect(stages.locator('[data-stage="first_answer"]')).toContainText("3 of 9 · 33 %");
      const changes = page.getByRole("table", { name: "Gained and lost between stages" });
      await expect(changes).toContainText("motor-latch#1, tank-cycle#1");
      await expect(changes).toContainText("tank-fill-once#1");
      const tasks = page.getByRole("table", { name: "Results per task" });
      await expect(tasks.getByRole("columnheader", { name: "Difficulty" })).toBeVisible();
      await expect(tasks.locator('[data-task="motor-latch"]')).toContainText("did not compile");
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
