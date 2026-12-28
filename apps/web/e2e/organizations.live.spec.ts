import {
  API_URL,
  expect,
  newVerifiedUser,
  SEED_PASSWORD,
  signIn,
  signInAsSeedUser,
  test,
  tokenFromMail,
} from "./fixtures/auth";

// Roadmap P3: invite and accept. The seed user owns the "Demo Water Works" team; a new user is
// invited from the organisation screen, accepts from the email, and appears among the members.
// One registration per run.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.skip(!SEED_PASSWORD, "AIPLC_SEED_PASSWORD is not set: no seed user");
test.setTimeout(90_000);

test("an owner invites a new member, who accepts from the email", async ({ page, browser }) => {
  await signInAsSeedUser(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: /^Organisation: .*Switch organisation$/ }).click();
  await page.getByRole("menuitem", { name: /Demo Water Works/ }).click();
  await expect(
    page.getByRole("button", { name: "Organisation: Demo Water Works Owner. Switch organisation" }),
  ).toBeVisible();

  const invitee = await newVerifiedUser(page.request, "invitee");
  await page.goto("/settings/organization");
  await page.getByLabel("Email address").fill(invitee.email);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const pending = page.getByRole("table", { name: "Pending invitations" });
  await expect(pending.getByRole("cell", { name: invitee.email, exact: true })).toBeVisible();

  const context = await browser.newContext();
  const inviteePage = await context.newPage();
  await signIn(inviteePage, invitee.email, invitee.password);
  const token = await tokenFromMail(inviteePage.request, invitee.email, /invited you to/);
  await inviteePage.goto(`/invitations/accept#token=${token}`);
  await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
  await expect(inviteePage.getByText("Invitation accepted")).toBeVisible();
  await context.close();

  await page.reload();
  const members = page.getByRole("table", { name: "Members" });
  await expect(members.getByText(invitee.email)).toBeVisible();
  await expect(pending.getByRole("cell", { name: invitee.email, exact: true })).toHaveCount(0);
});
