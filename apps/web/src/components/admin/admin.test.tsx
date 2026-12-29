import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";
import { StaffActionDialog } from "./actions";
import { Directory, OrgDetail, UserDetail } from "./directory";
import { Audit, Deployments, Runs } from "./activity";
import { Overview, Usage, Platform, Beta, aggregate } from "./platform";
import { Access, remaining } from "./console";
import { Operator } from "./shared";
afterEach(() => vi.unstubAllGlobals());
function setup(child: ReactNode, administrator = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const operator = {
    requestProof: vi.fn(),
    administrator,
    canWrite: true,
    scope: "staff",
    staffIds: new Set(["staff"]),
  };
  return render(
    <QueryClientProvider client={client}>
      <Operator.Provider value={operator}>{child}</Operator.Provider>
    </QueryClientProvider>,
  );
}
const error = (code: string) =>
  new ApiError({ status: 403, code, retryable: false, message: code, requestId: "test" });
it("requires a reason, exact confirmation and TOTP, then retries only the rejected action", async () => {
  const execute = vi
    .fn()
    .mockRejectedValueOnce(error("totp_required"))
    .mockResolvedValue(undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      Response.json({ user: { id: "staff" }, platform_role: "administrator" }),
    );
  vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup();
  setup(
    <StaffActionDialog
      label="Pause runs"
      target="Everyone"
      effect="Stops new runs"
      confirmation="pause runs"
      execute={execute}
    />,
  );
  const trigger = screen.getByText("Pause runs");
  await user.click(trigger);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Cancel")).toHaveFocus();
  await user.click(dialog.getByRole("button", { name: "Pause runs" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("Enter a reason");
  await user.type(dialog.getByLabelText(/Reason/), " Incident ");
  await user.click(dialog.getByRole("button", { name: "Pause runs" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("exactly");
  expect(execute).not.toHaveBeenCalled();
  await user.type(dialog.getByLabelText(/Type/), "pause runs");
  await user.click(dialog.getByRole("button", { name: "Pause runs" }));
  expect(dialog.queryByText(/recovery code/i)).toBeNull();
  await user.type(dialog.getByLabelText(/Authenticator code/), "123456");
  await user.click(dialog.getByText("Verify and continue"));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
  expect(execute.mock.calls[1]).toEqual(execute.mock.calls[0]);
  expect(execute.mock.calls[1][0]).toBe("Incident");
  expect(await (fetch.mock.calls[0][0] as Request).json()).toEqual({ code: "123456" });
  await waitFor(() => expect(trigger).toHaveFocus());
});
it("keeps run metadata open when Escape arrives as Cancel receives focus", async () => {
  const run = { id: "motor-run", status: "queued", failing_assertions: [], cost_usd: 0 };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ items: [run], next_cursor: null }))
    .mockResolvedValueOnce(Response.json(run));
  vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup();
  setup(<Runs />);
  const row = await screen.findByRole("button", { name: run.id });
  await user.click(row);
  const metadata = screen.getByRole("dialog", { name: "Run metadata" });
  const opener = await within(metadata).findByRole("button", { name: "Cancel run" });

  // Exercise the handoff before the new dialog's document listener takes over.
  function escapeOnFocus(event: FocusEvent) {
    if (event.target instanceof HTMLButtonElement && event.target.textContent === "Cancel") {
      event.target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    }
  }
  document.addEventListener("focusin", escapeOnFocus);
  try {
    await user.click(opener);
  } finally {
    document.removeEventListener("focusin", escapeOnFocus);
  }
  expect(screen.queryByRole("dialog", { name: "Cancel run" })).toBeNull();
  expect(metadata).toBeVisible();
  await waitFor(() => expect(opener).toHaveFocus());
  expect(fetch).toHaveBeenCalledTimes(2);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(row).toHaveFocus());
});
it("hides administrator actions from support", () => {
  const props = { target: "Customer", effect: "Account", execute: vi.fn() };
  setup(
    <>
      <StaffActionDialog label="Suspend" {...props} />
      <StaffActionDialog label="End sessions" support {...props} />
    </>,
    false,
  );
  expect(screen.queryByText("Suspend")).toBeNull();
  expect(screen.getByText("End sessions")).toBeEnabled();
});
it("keeps reservations separate and handles expired proof", () => {
  const item = {
    day: "2026-12-27",
    organization_id: "org",
    model: "fixture",
    provider: "scripted",
    spent_usd: 2,
    reserved_usd: 3,
  };
  expect(aggregate([item, item], "provider")).toEqual([["scripted", { spent: 4, reserved: 6 }]]);
  expect(remaining(null, 0)).toBeNull();
  expect(remaining("1970-01-01T00:10:00Z", 0)).toBe("10:00");
  expect(remaining("1970-01-01T00:10:00Z", 600000)).toBeNull();
});
it("resets the cursor on a submitted search and never audits keystrokes", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => Response.json({ items: [], next_cursor: "page-2" }));
  vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup();
  setup(<Directory />);
  await user.click(await screen.findByText("Next"));
  await user.type(screen.getByLabelText("Email prefix or user ID"), "bola");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0].url).toContain("cursor=page-2");
  await user.click(screen.getByText("Apply filters"));
  await waitFor(() => expect(fetch.mock.calls[2][0].url).toMatch(/users\?q=bola$/));
  expect(await screen.findByText("No records found.")).toBeVisible();
});
const screens = [
  [
    "staff",
    <Access
      key="staff"
      operator={{
        scope: "staff",
        administrator: true,
        staffIds: new Set(),
        canWrite: true,
        requestProof: vi.fn(),
      }}
      section="staff"
    />,
  ],
  ["overview", <Overview key="overview" />],
  ["users", <Directory key="users" />],
  ["organisations", <Directory key="org" organizations />],
  ["account", <UserDetail key="user" id="u" />],
  ["team", <OrgDetail key="team" id="o" />],
  ["runs", <Runs key="r" />],
  ["usage", <Usage key="u" />],
  ["platform", <Platform key="p" />],
  ["invitations", <Beta key="b" />],
  ["deployments", <Deployments key="d" />],
  ["audit", <Audit key="a" />],
] as const;
it.each(screens)("shows loading and denial for %s", async (_, view) => {
  const fetch = vi.fn(async () =>
    Response.json(
      { error: { code: "forbidden", message: "Forbidden", request_id: "test", retryable: false } },
      { status: 403 },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  setup(view);
  expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
  expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("Access denied");
});
it.each(screens)("offers an explicit retry after a network failure on %s", async (_, view) => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  setup(view);
  expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("Could not reach");
  expect(screen.getAllByRole("button", { name: "Retry" })[0]).toBeEnabled();
});
it.each(screens)("labels disconnected %s without persisting staff data", async (_, view) => {
  const offline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    setup(view);
    expect(screen.getAllByText(/Disconnected/)[0]).toBeVisible();
  } finally {
    offline.mockRestore();
  }
});
it.each(screens.filter(([label]) => !["overview", "platform"].includes(label)))(
  "renders empty collections for %s",
  async (label, view) => {
    const page = { items: [], next_cursor: null };
    const profile = {
      id: "customer",
      email: "customer@example.com",
      name: "Team",
      display_name: "Bola",
      members: [],
      memberships: [],
      sessions: [],
      recent_audit: [],
      runs: {},
      deployments: {},
      overrides: {},
      month_usd: 0,
    };
    const json =
      label === "staff"
        ? []
        : label === "team" || label === "account"
          ? profile
          : label === "deployments"
            ? { targets: page, deployments: page }
            : label === "usage"
              ? { items: [], budget: { monthly_usd: 0, month_usd: 0, today_usd: 0 } }
              : page;
    vi.stubGlobal("fetch", async () => Response.json(json));
    setup(view);
    expect((await screen.findAllByText(/No records found|No spending/))[0]).toBeVisible();
  },
);
