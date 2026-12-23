import { readFileSync } from "node:fs";
import path from "node:path";

import type { BrowserContext, Page, WebSocketRoute } from "@playwright/test";

import { API_URL, apiPost, expect, newVerifiedUser, signIn, test } from "./fixtures/auth";
import { savedProgram, saveBoth, words } from "./fixtures/exports";

// Roadmap F4 Definition of Done against the real API, run worker and sandbox pair: golden and
// known-bad programs, stopping, losing the connection mid-run, tenancy and the server draft.
// Every run is real time (a motor run is about a minute), one at a time per account.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.skip(!process.env.AIPLC_RUN_WORKER, "AIPLC_RUN_WORKER is not set: no run worker");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);
const RUN_TIMEOUT = 200_000;

const plant = path.resolve(__dirname, "../../../plants/motor-start-stop");
const GOLDEN = readFileSync(path.join(plant, "golden.st"), "utf8");
const NO_LATCH = readFileSync(path.join(plant, "known-bad/no-latch.st"), "utf8");

let context: BrowserContext;
let project: string;

test.beforeAll(async ({ browser }, { project: { use } }) => {
  context = await browser.newContext({ baseURL: use.baseURL });
  const page = await context.newPage();
  const owner = await newVerifiedUser(context.request, "runs");
  await signIn(page, owner.email, owner.password);
  await page.close();
});
test.afterAll(() => context?.close());

test.beforeEach(async () => {
  const created = await apiPost(context.request, "/v1/projects", { name: "Motor start/stop" });
  expect(created.status(), await created.text()).toBe(201);
  project = ((await created.json()) as { id: string }).id;
});

const status = (page: Page) => page.getByTestId("status-run");
const editor = (page: Page) => page.locator(".monaco-editor").first();

/** A project without a program opens on its spec (F5). */
async function showProgram(page: Page) {
  await page
    .getByRole("group", { name: "Centre view" })
    .getByRole("button", { name: "Program" })
    .click();
  await expect(editor(page).locator(".view-lines")).toBeVisible();
}

async function open(): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(
    (key) => localStorage.setItem(key, "motor-start-stop"),
    `zoralogic-plant:${project}`,
  );
  await page.goto(`/projects/${project}`);
  await showProgram(page);
  return page;
}

/** Paste, as an engineer would: the editor must send exactly this text. */
async function paste(page: Page, source: string) {
  await editor(page).locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    document.activeElement!.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, source);
}

/** Press Run and return the id of the run it created. */
async function run(page: Page): Promise<string> {
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/runs"),
  );
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const response = await created;
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

async function json(page: Page, url: string) {
  const response = await page.request.get(`/api/v1${url}`);
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

test("the golden program passes, and the connection may drop on the way", async ({ browser }) => {
  const page = await open();
  const sockets: { url: string; client: WebSocketRoute }[] = [];
  await page.routeWebSocket(/\/api\/v1\/runs\/.*\/events/, (client) => {
    client.connectToServer();
    sockets.push({ url: client.url(), client });
  });
  await page.reload(); // routes apply to pages opened after them
  await showProgram(page);
  await paste(page, GOLDEN);
  const id = await run(page);
  const { source } = (await json(page, `/projects/${project}/programs`)).items[0];
  if (source !== undefined) expect(source).toBe(GOLDEN);

  // Mid-simulation, the connection is lost. The view catches up from the last event it saw.
  await expect(status(page)).toHaveText("Simulating 2 of 3", { timeout: RUN_TIMEOUT });
  const before = sockets.length;
  await sockets.at(-1)!.client.close({ code: 1011 });
  await expect.poll(() => sockets.length, { timeout: 30_000 }).toBeGreaterThan(before);
  expect(Number(new URL(sockets.at(-1)!.url).searchParams.get("after_seq"))).toBeGreaterThan(0);

  await expect(status(page)).toContainText("Passed", { timeout: RUN_TIMEOUT });

  // What is on screen is the stored report, rule by rule.
  const report = await json(page, `/runs/${id}/report`);
  expect(report.status).toBe("passed");
  expect(report.summary.scenarios_passed).toBe(3);
  await page.goto(`/projects/${project}/runs/${id}`);
  const view = page.locator('[data-slot="verification-report"]');
  await expect(view).toHaveAttribute("data-status", "passed");
  await expect(view).toContainText("passed in all 3 scenarios");
  await expect(view).toContainText(report.program.sha256.slice(0, 8));
  for (const scenario of report.scenarios) {
    for (const assertion of scenario.assertions) await expect(view).toContainText(assertion.text);
  }

  // Both files say that it passed, and the .st file holds the saved program byte for byte.
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const { dialog, st, xml } = await saveBoth(page, 1);
  await expect(dialog.getByRole("region", { name: "Verification" })).toContainText("Verified");
  expect(st.name).toMatch(/-v1\.st$/);
  expect(xml.name).toMatch(/-v1\.plcopen\.xml$/);
  for (const { text } of [st, xml]) {
    expect(words(text)).toContain("PASSED. 3 of 3 scenarios passed on the simulated plant");
    expect(text).toContain("Draft — requires engineer review");
    expect(text).toContain(id);
  }
  const { program_id } = await json(page, `/runs/${id}`);
  const saved = await json(page, `/programs/${program_id}`);
  expect(savedProgram(st.text)).toEqual({ source: saved.source, sha256: report.program.sha256 });
  // The editor may save the other kind of line end; the program is the one that was pasted.
  expect(saved.source.replaceAll("\r\n", "\n")).toBe(GOLDEN);
  expect(xml.text).toContain("http://www.plcopen.org/xml/tc6_0200");
  await page.keyboard.press("Escape");

  // Another account gets the not-found screen for the run, and 404 from the API.
  const other = await browser.newContext();
  const stranger = await newVerifiedUser(other.request, "runs-other");
  const otherPage = await other.newPage();
  await signIn(otherPage, stranger.email, stranger.password);
  await otherPage.goto(`/projects/${project}/runs/${id}`);
  await expect(otherPage.getByRole("heading", { level: 1, name: /not found/ })).toBeVisible();
  expect((await otherPage.request.get(`/api/v1/runs/${id}/report`)).status()).toBe(404);
  await other.close();
  await page.close();
});

test("a known-bad program fails and names the assertion", async () => {
  const page = await open();
  await paste(page, NO_LATCH);
  const id = await run(page);
  await expect(status(page)).toContainText("Failed", { timeout: RUN_TIMEOUT });

  const report = await json(page, `/runs/${id}/report`);
  expect(report.failure_category).toBe("assertions_failed");
  await page.goto(`/projects/${project}/runs/${id}`);
  const view = page.locator('[data-slot="verification-report"]');
  await expect(view).toHaveAttribute("data-status", "failed");
  await expect(view).toContainText("A2");
  await expect(view).toContainText("The motor keeps running after START is released");
  await expect(view.getByText(/Every assertion and safety rule passed/)).toHaveCount(0);
  await page.close();
});

test("stopping a run cancels it and concludes nothing", async () => {
  const page = await open();
  await paste(page, GOLDEN);
  const id = await run(page);
  await expect(status(page)).toContainText("Simulating", { timeout: RUN_TIMEOUT });
  await page.getByRole("button", { name: "Stop run" }).click();
  await expect(status(page)).toContainText("Cancelled", { timeout: 60_000 });
  expect((await json(page, `/runs/${id}`)).status).toBe("cancelled");
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await page.close();
});

test("two tabs share one draft and never overwrite each other silently", async () => {
  const first = await open();
  await paste(first, NO_LATCH);
  await expect(first.getByText(/^Draft saved/)).toBeVisible();
  const second = await open();
  await expect(editor(second)).toContainText("Known-bad: no seal-in contact");

  await paste(first, "(* first tab *)");
  await expect
    .poll(async () => (await json(first, `/projects/${project}/program-draft`)).draft.source)
    .toBe("(* first tab *)");
  await paste(second, "(* second tab *)");
  const clash = second.getByRole("dialog", { name: /changed in another tab or device/ });
  await expect(clash).toBeVisible();
  const { draft } = await json(first, `/projects/${project}/program-draft`);
  expect(draft.source).toBe("(* first tab *)");

  await clash.getByRole("button", { name: "Use the other copy" }).click();
  await expect(editor(second)).toContainText("(* first tab *)");
  await first.close();
  await second.close();
});
