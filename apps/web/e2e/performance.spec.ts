import { gzipSync } from "node:zlib";
import { test, expect } from "@playwright/test";
import { prepare, productPages, publicPages } from "./fixtures/readiness";

test.skip(process.env.F12_BUDGETS !== "1", "Measure separately on an idle production build");
const sizes = new Map<string, number>();

for (const path of [...publicPages, ...productPages, "/admin/staff"]) {
  test("initial JavaScript and LCP " + path, async ({ page }) => {
    test.setTimeout(120000);
    // Playwright routing disables the HTTP cache. Use a fresh document and
    // buffered observer for each cold navigation, with no user input.
    await prepare(page, path);
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          document.documentElement.dataset.lcp = String(entry.startTime);
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const paints: number[] = [];
    let bytes = 0;
    for (let i = 0; i < 5; i++) {
      const response = await page.goto(path);
      expect(response?.ok()).toBeTruthy();
      await expect(page.locator("main:not([aria-busy=true])").first()).toBeVisible({
        timeout: 15000,
      });
      await expect(page.locator("main [aria-busy=true]")).toHaveCount(0, { timeout: 15000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.waitForFunction(() => !!document.documentElement.dataset.lcp);
      await page.waitForLoadState("networkidle");
      paints.push(await page.evaluate(() => Number(document.documentElement.dataset.lcp)));
      if (i === 0) {
        // The server's initial script set, including bootstrap preloads. Browser
        // module support means legacy nomodule polyfills are never downloaded.
        const urls = await page.evaluate(
          (html) => {
            const doc = new DOMParser().parseFromString(html, "text/html");
            return Array.from(
              doc.querySelectorAll("script[src]:not([nomodule]),link[rel=preload][as=script]"),
              (el) => el.getAttribute("src") || el.getAttribute("href")!,
            );
          },
          await response!.text(),
        );
        expect(urls.length).toBeGreaterThan(0);
        for (const url of new Set(urls)) {
          if (!sizes.has(url)) {
            const asset = await page.request.get(url);
            expect(asset.ok()).toBeTruthy();
            sizes.set(url, gzipSync(await asset.body()).length);
          }
          bytes += sizes.get(url)!;
        }
      }
    }
    const median = paints.sort((a, b) => a - b)[2];
    const limit = path.startsWith("/projects/") ? 500 : 350;
    console.log(path, Math.ceil(bytes / 1024), "KiB", median, "ms");
    expect.soft(bytes).toBeLessThanOrEqual(limit * 1024);
    expect(median).toBeLessThanOrEqual(2500);
  });
}
