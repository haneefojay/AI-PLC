import { type Page } from "@playwright/test";
import axe from "axe-core";
import spec from "../../../schemas/examples/io-spec/valid-start.json";
import {
  test,
  expect,
  apiPost,
  API_URL,
  signInAsStaff,
  signInAsSeedUser,
  SEED_EMAIL,
  SEED_PASSWORD,
  signIn,
} from "./fixtures/auth";

// Run only against the disposable development seed, after other browser tests.
// Global revocation invalidates the sessions used by every other fixture.
test.skip(process.env.AIPLC_P13_TEST !== "1", "Requires isolated P13 development services");
test.setTimeout(240000);
test.use({ actionTimeout: 15000 });
const origin = () => new URL(test.info().project.use.baseURL!).origin;
async function act(page: Page, name: string, reason: string, confirmation?: string) {
  const button = page.getByRole("button", { name, exact: true });
  await button.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.getByLabel(/Reason/).fill(reason);
  if (confirmation) await dialog.getByLabel(/Type/).fill(confirmation);
  await dialog.getByRole("button", { name, exact: true }).click();
  await expect(dialog).toBeHidden();
}
async function prepareAgent(page: Page) {
  const project = await apiPost(page.request, "/v1/projects", {
    name: "P13 motor control " + Date.now(),
  });
  expect(project.status()).toBe(201);
  const route = "/v1/projects/" + (await project.json()).id + "/spec";
  const edited = await page.request.patch("/api" + route, {
    headers: { Origin: origin() },
    data: { revision: 0, draft: spec },
  });
  expect(edited.status(), await edited.text()).toBe(200);
  const confirmed = await apiPost(page.request, route + "/confirm", { revision: 1 });
  expect(confirmed.ok(), await confirmed.text()).toBeTruthy();
  return { mode: "agent", spec_version_id: (await confirmed.json()).id };
}
async function checkView(page: Page, path: string) {
  await page.goto("/admin" + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  await expect(
    page.getByRole("main").locator('a[href^="/projects"],a[href^="/reports"]'),
  ).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(spec.io[0].tag);
  const issues = await page.evaluate(async (source) => {
    const script = document.createElement("script");
    script.textContent = source;
    document.head.append(script);
    const result = await (window as unknown as { axe: typeof axe }).axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
    });
    return result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]);
  }, axe.source);
  expect.soft(issues, path).toEqual([]);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dark of [true, false]) {
      await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
      await expect(page.getByText(/Admin console ·/)).toBeInViewport();
      expect(
        await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth),
        path,
      ).toBeTruthy();
    }
  }
}
test("P13 staff controls, role isolation, audit and session loss", async ({
  page,
  browser,
  baseURL,
}) => {
  expect(
    API_URL &&
      SEED_PASSWORD &&
      process.env.AIPLC_SEED_ADMINISTRATOR_TOTP &&
      process.env.AIPLC_SEED_SUPPORT_TOTP,
  ).toBeTruthy();
  const customer = await browser.newPage({ baseURL }),
    support = await browser.newPage({ baseURL });
  await signInAsSeedUser(customer);
  const me = await (await customer.request.get("/api/v1/me")).json();
  const id = me.user.id;
  const user = "/users/" + id;
  const org = "/organizations/" + me.active_organization_id;
  const body = await prepareAgent(customer);
  await customer.goto("/admin");
  await expect(customer.getByText("404", { exact: true })).toBeVisible();
  expect((await customer.request.get("/api/v1/admin/overview")).status()).toBe(404);
  await signInAsStaff(support, "support");
  await support.goto("/admin" + user);
  await expect(support.getByRole("button", { name: "End sessions" })).toBeVisible();
  await expect(support.getByText("Suspend user")).toHaveCount(0);
  await expect(support.getByText("Beta invitations")).toHaveCount(0);
  expect(
    (
      await apiPost(support.request, "/v1/admin" + user + "/suspend", { reason: "Role test" })
    ).status(),
  ).toBe(403);
  await signInAsStaff(page, "administrator");
  const leaks: string[] = [];
  page.on("response", async (r) => {
    if (r.request().method() !== "GET" || !r.url().includes("/v1/admin/") || !r.ok()) return;
    const text = await r.text().catch(() => "");
    if (
      /"(source|program_source|spec|specification|prompt|agent_log|trace|model_reply|recovery_codes|password_hash|secret|token)"\s*:/.test(
        text,
      )
    )
      leaks.push(r.url());
  });
  const tag = "P13 " + Date.now();
  for (const path of [
    "",
    "/users",
    "/organizations",
    org,
    "/runs",
    "/usage",
    "/platform",
    "/beta",
    "/deployments",
    "/staff",
    "/audit",
    user,
  ])
    await checkView(page, path);
  try {
    await act(page, "Suspend user", tag + " suspend");
    expect((await customer.request.get("/api/v1/me")).status()).toBe(401);
    await act(page, "Reactivate user", tag + " restore");
    await signIn(customer, SEED_EMAIL, SEED_PASSWORD!);
    await page.reload(); // The new session was created in a different browser.
    await act(page, "End sessions", tag + " logout");
    expect((await customer.request.get("/api/v1/me")).status()).toBe(401);
    await signIn(customer, SEED_EMAIL, SEED_PASSWORD!);
    await page.goto("/admin/platform");
    for (const kind of ["AI", "runs"]) {
      const key = kind.toLowerCase();
      await act(page, "Pause " + kind, tag + " pause " + key, "pause " + key);
      const rejected = await apiPost(customer.request, "/v1/runs", body);
      expect((await rejected.json()).error.code).toBe(key + "_paused");
      await act(page, "Resume " + kind, tag + " resume " + key, "resume " + key);
    }
    await act(page, "Revoke all sessions", tag + " revoke", "revoke all sessions");
    for (const p of [support, customer])
      expect((await p.request.get("/api/v1/me")).status()).toBe(401);
    expect((await page.request.get("/api/v1/me")).status()).toBe(200);
    await page.goto("/admin/audit");
    for (const reason of [
      "suspend",
      "restore",
      "logout",
      "pause ai",
      "resume ai",
      "pause runs",
      "resume runs",
      "revoke",
    ])
      await expect(page.getByText(tag + " " + reason, { exact: true })).toBeVisible();
    expect(leaks).toEqual([]);
  } finally {
    const switches = await (await page.request.get("/api/v1/admin/switches")).json();
    for (const key of ["ai", "runs"])
      if (switches[key + "_paused"])
        await page.request.put("/api/v1/admin/switches/" + key, {
          headers: { Origin: origin() },
          data: { paused: false, reason: "P13 cleanup", confirmation: "resume " + key },
        });
    const current = await (await page.request.get("/api/v1/admin" + user)).json();
    if (current.suspended_at)
      await apiPost(page.request, "/v1/admin" + user + "/reactivate", { reason: "P13 cleanup" });
    await customer.close();
    await support.close();
  }
});
