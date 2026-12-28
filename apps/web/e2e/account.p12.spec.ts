import {
  test,
  expect,
  newVerifiedUser,
  apiPost,
  signInAsStaff,
  signIn,
  tokenFromMail,
} from "./fixtures/auth";

test.skip(process.env.AIPLC_P12_TEST !== "1", "Disposable local accounts and Mailpit only");
test.setTimeout(150000);
test("local readiness with current policies, personal ZIP, self and administrator deletion", async ({
  page,
  browser,
  baseURL,
}) => {
  const account = await newVerifiedUser(page.request, "account");
  const first = await apiPost(page.request, "/v1/auth/sign-in", {
    email: account.email,
    password: account.password,
  });
  expect(first.status()).toBe(200);
  const me = await (await page.request.get("/api/v1/me")).json();
  expect(me.policy.accepted_at).toBeNull();
  await page.goto("/projects?status=active");
  await page.getByRole("button", { name: "Accept terms and privacy notice" }).click();
  await expect(page.getByRole("heading", { name: /1 of 3 · Describe/ })).toBeVisible();
  await expect(page).toHaveURL(/projects\?status=active$/);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/api/v1/"))
      writes.push(request.method());
  });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: /2 of 3 · Verify/ })).toBeFocused();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: /3 of 3 · Report/ })).toBeVisible();
  await page.getByRole("button", { name: "Finish tour" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Replay tour" }).click();
  await page.getByRole("button", { name: "Skip tour" }).click();
  expect(writes).toEqual([]);
  await page.goto("/settings#privacy");
  await expect(page.getByText(/Terms 2026-12-27 · Privacy/)).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export my data" }).click();
  const zip = await file;
  expect(zip.suggestedFilename()).toBe("zoralogic.zip");
  const stream = await zip.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const contents = Buffer.concat(chunks);
  expect(contents.subarray(0, 2).toString()).toBe("PK");
  expect(contents.includes("acceptances.json")).toBeTruthy();
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Schedule deletion" }).click();
  await expect(page).toHaveURL(/sign-in/);
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
  const token = await tokenFromMail(page.request, account.email, /Cancel account deletion/);
  await page.goto("/deletion/cancel#token=" + token);
  await page.getByRole("button", { name: "Keep my account" }).click();
  await expect(page.getByText("Deletion cancelled", { exact: true })).toBeVisible();
  await signIn(page, account.email, account.password);
  const staff = await browser.newPage({ baseURL });
  try {
    await signInAsStaff(staff, "administrator");
    await staff.goto("/admin/users/" + me.user.id);
    await staff.getByRole("button", { name: "Schedule deletion" }).click();
    const dialog = staff.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await dialog.getByLabel(/Reason/).fill("Requested removal of disposable test account");
    await dialog.getByRole("button", { name: "Schedule deletion" }).click();
    await expect(staff.getByText("Deletion pending", { exact: true })).toBeVisible();
    expect((await page.request.get("/api/v1/me")).status()).toBe(401);
  } finally {
    await staff.close();
  }
});
