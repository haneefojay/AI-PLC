import { expect, test } from "@playwright/test";

// The plant screens against the real API (roadmap P2: a reference plant and its golden-program
// trace render and play back in the browser). Runs only when AIPLC_API_URL names a running API,
// and the web build proxies /api to it (AIPLC_API_ORIGIN at build time, default
// http://localhost:8000). The plants API is public: no session is needed.
//
//   AIPLC_API_URL=http://localhost:8000 pnpm test:e2e plants.live

const API_URL = process.env.AIPLC_API_URL;
test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");

interface Plant {
  id: string;
  name: string;
  scenarios: { id: string }[];
}

test("every plant and every golden trace from the API renders and plays", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const list = await request.get(`${API_URL}/v1/plants`);
  expect(list.ok(), `GET ${API_URL}/v1/plants`).toBeTruthy();
  const plants = ((await list.json()) as { items: Plant[] }).items;
  expect(plants.length).toBeGreaterThanOrEqual(2);

  await page.goto("/plants");
  for (const p of plants) await expect(page.getByRole("link", { name: p.name })).toBeVisible();

  for (const plant of plants) {
    const detail = await (await request.get(`${API_URL}/v1/plants/${plant.id}`)).json();
    for (const scenario of plant.scenarios) {
      const trace = await (
        await request.get(
          `${API_URL}/v1/plants/${plant.id}/reference-trace?scenario=${scenario.id}`,
        )
      ).json();
      await page.goto(`/plants/${plant.id}?scenario=${scenario.id}`);
      await expect(page.getByRole("heading", { name: plant.name, level: 1 })).toBeVisible();
      await expect(page.getByTestId("golden-result")).toContainText("Golden passed");

      // Every signal of the trace has a row, and every diagram item is drawn. A long trace keeps
      // only the rows near the visible ones in the page, so scroll through it in trace order.
      const rows = page.locator('[data-part="rows"]');
      await rows.evaluate((el) => el.scrollTo(0, 0));
      for (const s of trace.signals as { name: string }[]) {
        const row = page.locator(`[data-signal="${s.name}"]`);
        await expect(async () => {
          if ((await row.count()) === 0) {
            await rows.evaluate((el) => el.scrollBy(0, el.clientHeight / 2));
          }
          await expect(row).toHaveCount(1, { timeout: 200 });
        }, `the row of ${s.name}`).toPass({ timeout: 5_000 });
      }
      const drawing = page.locator('[data-slot="plant-view"]');
      for (const item of detail.definition.diagram.items as (
        { ref: string } | { passive: true; label: string }
      )[]) {
        if ("ref" in item) {
          await expect(drawing.locator(`[data-ref="${item.ref}"]`)).toHaveCount(1);
        } else {
          // Drawn and not simulated: named in the drawing's text, with no state of its own.
          await expect(drawing).toHaveAccessibleName(new RegExp(`${item.label}\\.$`));
          await expect(drawing.locator('[data-passive="true"]:not([data-state])')).toHaveCount(1);
        }
      }

      // The I/O table matches the definition, row for row.
      const io = page.getByRole("table", { name: "I/O map" });
      const tags = (detail.definition.io as { tag: string; iec_location: string }[]).map(
        (p) => p.tag,
      );
      await expect(io.locator("tbody tr")).toHaveCount(tags.length);
      for (const p of detail.definition.io as { tag: string; iec_location: string }[]) {
        await expect(io.locator(`[data-tag="${p.tag}"]`)).toContainText(p.iec_location);
      }

      // The end of the run shows the last sample everywhere.
      await page.getByRole("group", { name: /^Trace plot/ }).focus();
      await page.keyboard.press("End");
      const last = trace.t_ms[trace.t_ms.length - 1];
      await expect(page.locator('[data-part="time"]')).toContainText(
        `${(last / 1000).toFixed(2)} / ${(trace.duration_ms / 1000).toFixed(2)} s`,
      );
    }
  }
});
