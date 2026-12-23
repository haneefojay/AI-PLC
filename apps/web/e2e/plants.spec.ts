import { expect, test, type Page } from "@playwright/test";

import motorDetail from "./fixtures/plants/motor-start-stop.json";
import motorNormal from "./fixtures/plants/motor-start-stop.normal.trace.json";
import notFound from "./fixtures/plants/not-found.json";
import plants from "./fixtures/plants/plants.json";
import tankDetail from "./fixtures/plants/tank-fill-drain.json";
import tankEstop from "./fixtures/plants/tank-fill-drain.estop-mid-fill.trace.json";
import tankNormal from "./fixtures/plants/tank-fill-drain.normal.trace.json";
import tankSensor from "./fixtures/plants/tank-fill-drain.sensor-failure.trace.json";
import tankStuck from "./fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

// The plant catalogue, plant view and trace playback (frontend roadmap F2, design spec §11),
// driven by responses recorded from the real API (e2e/fixtures/plants). plants.live.spec.ts runs
// the same screens against a running API.

type TraceDoc = typeof tankNormal;
const DETAILS: Record<string, unknown> = {
  "tank-fill-drain": tankDetail,
  "motor-start-stop": motorDetail,
};
const TRACES: Record<string, Record<string, unknown>> = {
  "tank-fill-drain": {
    normal: tankNormal,
    "stuck-high-switch": tankStuck,
    "estop-mid-fill": tankEstop,
    "sensor-failure": tankSensor,
  },
  "motor-start-stop": { normal: motorNormal },
};
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "X-Request-ID",
};

/** Answer the API from fixtures; `traceFor` can replace a trace (for the performance test). */
async function mockApi(page: Page, traceFor?: (plant: string, scenario: string) => unknown) {
  await page.route("**/health", (route) =>
    route.fulfill({ json: { status: "ok", version: "0.1.0" } }),
  );
  // The browser reaches the API through the web origin's /api rewrite (B3).
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/plants"),
    (route) => {
      const url = new URL(route.request().url());
      // v1, plants, id?, reference-trace? (after the /api prefix)
      const parts = url.pathname.split("/").filter(Boolean).slice(1);
      if (parts.length === 2) return route.fulfill({ json: plants });
      const detail = DETAILS[parts[2]];
      if (!detail) return route.fulfill({ status: 404, headers: CORS, json: notFound });
      if (parts.length === 3) return route.fulfill({ json: detail });
      const scenario = url.searchParams.get("scenario") ?? "";
      const trace = traceFor?.(parts[2], scenario) ?? TRACES[parts[2]][scenario];
      if (!trace) return route.fulfill({ status: 404, headers: CORS, json: notFound });
      return route.fulfill({ json: trace });
    },
  );
}

const plot = (page: Page) => page.getByRole("group", { name: /^Trace plot/ });
const time = (page: Page) => page.locator('[data-part="time"]');

/** The cursor's sample index, from the time the playback bar shows. */
async function cursorIndex(page: Page, trace: TraceDoc): Promise<number> {
  const text = (await time(page).innerText()).split("/")[0].trim();
  return trace.t_ms.indexOf(Math.round(Number(text) * 1000));
}

function sample(trace: TraceDoc, name: string, k: number) {
  return trace.signals.find((s) => s.name === name)!.values[k];
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("the catalogue lists the plants and opens one", async ({ page }) => {
  await page.goto("/plants");
  await expect(page.getByRole("heading", { name: "Plants", level: 1 })).toBeVisible();
  for (const p of plants.items)
    await expect(page.getByRole("link", { name: p.name })).toBeVisible();
  await page.getByRole("link", { name: "Tank fill and drain" }).click();
  await expect(page).toHaveURL(/\/plants\/tank-fill-drain$/);
  await expect(page.getByRole("heading", { name: "Tank fill and drain", level: 1 })).toBeVisible();
  const rail = page.getByRole("navigation", { name: "Primary" });
  await expect(rail.getByRole("link", { name: "Plants" })).toHaveAttribute("aria-current", "page");
});

test("the golden trace plays with the plant and the trace in step", async ({ page }) => {
  await page.goto("/plants/tank-fill-drain");
  await expect(plot(page)).toBeVisible();
  await page.getByRole("radio", { name: "4×" }).click();
  await page.getByRole("button", { name: "Play (Space)" }).click();
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Pause (Space)" }).click();

  const k = await cursorIndex(page, tankNormal);
  expect(k).toBeGreaterThan(100); // about 10 s of plant time at 4×

  // The tank's label, the pump, the inlet valve and the trace rows show the same sample.
  const pct = sample(tankNormal, "T1.level_pct", k) as number;
  await expect(page.locator('[data-ref="T1"] [data-part="labels"]')).toContainText(
    `${pct.toFixed(1)} %`,
  );
  const running = sample(tankNormal, "P1.running", k) as boolean;
  await expect(page.locator('[data-ref="P1"]')).toHaveAttribute(
    "data-state",
    running ? "on" : "off",
  );
  const inlet = sample(tankNormal, "INLET", k) ? "TRUE" : "FALSE";
  await expect(page.locator('[data-signal="INLET"] [data-part="value"]')).toHaveText(
    `value ${inlet}`,
  );
  await expect(
    page.getByRole("table", { name: "I/O map" }).locator('[data-tag="INLET"]'),
  ).toContainText(inlet);
  const seconds = (tankNormal.t_ms[k] / 1000).toFixed(2);
  await expect(page.getByRole("contentinfo", { name: "Status" })).toContainText(
    `Paused · normal · ${seconds} s`,
  );
});

test("Enlarge shows the plant at the same cursor, and Escape returns to its button", async ({
  page,
}) => {
  await page.goto("/plants/tank-fill-drain");
  await expect(plot(page)).toBeVisible();
  const small = await page.locator('[data-slot="plant-view"]').boundingBox();
  const enlarge = page.getByRole("button", { name: "Enlarge" });
  await enlarge.click();
  const dialog = page.getByRole("dialog", { name: "Tank fill and drain" });
  await expect(dialog).toContainText("at 0.00 s");
  const drawing = dialog.locator('[data-slot="plant-view"]');
  await expect(drawing).toHaveAccessibleName(/^Tank fill and drain at 0\.00 s/);
  expect((await drawing.boundingBox())!.width).toBeGreaterThan(small!.width);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(enlarge).toBeFocused();
});

test("scrubbing moves every view and pauses", async ({ page }) => {
  await page.goto("/plants/tank-fill-drain");
  const slider = page.getByRole("slider", { name: "Time" });
  await slider.focus();
  await page.keyboard.press("End");
  await expect(time(page)).toHaveText("32.95 / 33.00 s");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(time(page)).toHaveText("31.95 / 33.00 s");
  await page.keyboard.press("ArrowLeft");
  await expect(time(page)).toHaveText("31.90 / 33.00 s");
  await expect(slider).toHaveAttribute("aria-valuetext", "31.90 seconds of 33.00");

  // A click on the plot puts the cursor there.
  await page.keyboard.press("Home");
  const box = (await plot(page).boundingBox())!;
  await page.mouse.click(box.x + box.width - 20, box.y + box.height / 2);
  const k = await cursorIndex(page, tankNormal);
  expect(k).toBeGreaterThan(tankNormal.t_ms.length * 0.9);
});

test("a fault case shows FAULT INJECTED and what the switch should have read", async ({ page }) => {
  await page.goto("/plants/tank-fill-drain");
  await page.getByRole("combobox", { name: "Scenario" }).click();
  await page.getByRole("option", { name: /stuck-high-switch/ }).click();
  await expect(page).toHaveURL(/scenario=stuck-high-switch/);
  await expect(page.getByText("1 fault injected")).toBeVisible();

  await plot(page).focus();
  await page.keyboard.press("End");
  const lsh = page.locator('[data-ref="LSH"]');
  await expect(lsh).toHaveAttribute("data-faulted", "true");
  await expect(lsh).toContainText("FAULT INJECTED");
  await expect(lsh).toContainText("should read TRUE");
  await expect(page.locator('[data-signal="LS_HIGH"] [data-part="ghost"]')).toBeVisible();
  await expect(page.getByText("should have read", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /should read TRUE/ })).toBeVisible();
});

test("the motor plant draws from its own definition", async ({ page }) => {
  await page.goto("/plants/motor-start-stop");
  await expect(plot(page)).toBeVisible();
  for (const item of motorDetail.definition.diagram.items) {
    await expect(page.locator(`[data-ref="${item.ref}"]`)).toBeVisible();
  }
});

test("a plant that does not exist says so", async ({ page }) => {
  await page.goto("/plants/no-such-plant");
  await expect(page.getByText("No plant called “no-such-plant”")).toBeVisible();
  await page.getByRole("link", { name: "All plants" }).click();
  await expect(page).toHaveURL(/\/plants$/);
});

test("a 90 s trace with 20 signals renders and scrubs without long tasks", async ({ page }) => {
  // 90 s at 10 ms: 9,000 samples for each of the tank's 20 signals.
  const n = 9000;
  const t = Array.from({ length: n }, (_, i) => i * 10);
  const long = {
    ...tankNormal,
    step_ms: 10,
    duration_ms: n * 10,
    t_ms: t,
    signals: tankNormal.signals.map((s) => ({
      ...s,
      values: t.map((_, i) => {
        const src = s.values[Math.floor((i / n) * s.values.length)];
        return typeof src === "number" && s.type !== "INT" ? src + Math.sin(i / 7) * 0.5 : src;
      }),
    })),
  };
  await page.unrouteAll();
  await mockApi(page, (plant, scenario) => (scenario === "normal" ? long : undefined));
  await page.addInitScript(() => {
    (window as unknown as { longTasks: number[] }).longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        (window as unknown as { longTasks: number[] }).longTasks.push(e.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("/plants/tank-fill-drain");
  await expect(time(page)).toHaveText("0.00 / 90.00 s");
  await page.waitForTimeout(500);
  const firstRender = await page.evaluate(() =>
    (window as unknown as { longTasks: number[] }).longTasks.splice(0),
  );

  await plot(page).focus();
  for (let i = 0; i < 100; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect(time(page)).toHaveText("89.99 / 90.00 s");
  const scrub = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);

  // A canary task proves the observer works here, so an empty list means no long tasks.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        setTimeout(() => {
          const start = performance.now();
          while (performance.now() - start < 80);
          setTimeout(resolve, 50);
        }, 0),
      ),
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.length),
    )
    .toBe(scrub.length + 1);

  test.info().annotations.push({
    type: "long tasks",
    description: `first render ${JSON.stringify(firstRender.map(Math.round))}, scrubbing ${JSON.stringify(scrub.map(Math.round))}`,
  });
  // Scrubbing is the interaction: no step may block the main thread for a perceptible time.
  expect(Math.max(0, ...scrub)).toBeLessThan(100);
  expect(scrub.filter((d) => d > 50).length).toBeLessThanOrEqual(5);
});
