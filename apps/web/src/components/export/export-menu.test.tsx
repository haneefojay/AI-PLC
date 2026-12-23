import type { ProgramExports } from "@aiplc/ts-contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportMenu } from "./export-menu";

// The export dialog (design spec §17) against `export.v1`: the status before the files, only what
// is available, and every way a download can end.

const PROGRAM = "01a28af1-c758-7269-95c9-675dfb8959fa";
const RUN = "01a28af1-c75f-7d41-a5d7-6f0c94b2a111";
const PASSED: ProgramExports = {
  program_id: PROGRAM,
  version: 3,
  written_as: "st",
  scripted: false,
  draft_label: "Draft — requires engineer review",
  verification: {
    status: "passed",
    summary: "PASSED. 3 of 3 scenarios passed on the simulated plant Motor start-stop.",
    run_id: RUN,
    verification_level: "reference_plant",
    plant_name: "Motor start-stop",
    scenarios_passed: 3,
    scenarios_total: 3,
    assertions_failed: 0,
    finished_at: "2026-12-21T21:51:26Z",
  },
  formats: [
    { format: "st", filename: "motor-v3.st", available: true, reasons: [] },
    { format: "plcopen-xml", filename: "motor-v3.plcopen.xml", available: true, reasons: [] },
  ],
};
const FAILED: ProgramExports = {
  ...PASSED,
  verification: {
    ...PASSED.verification,
    status: "failed",
    summary: "FAILED. 1 of 3 scenarios passed on the simulated plant Motor start-stop.",
  },
};
const NOT_VERIFIED: ProgramExports = {
  ...PASSED,
  verification: {
    status: "not_verified",
    summary: "NOT VERIFIED. No run of this version has finished with a result.",
    run_id: null,
    verification_level: null,
    plant_name: null,
    scenarios_passed: null,
    scenarios_total: null,
    assertions_failed: null,
    finished_at: null,
  },
};

function envelope(status: number, code: string, message: string, extra: object = {}) {
  const { headers, ...error } = extra as { headers?: Record<string, string> };
  return () =>
    Response.json(
      { error: { code, message, retryable: false, request_id: "r1", ...error } },
      { status, headers },
    );
}

let described: () => Response;
let file: () => Response | Promise<Response>;
const asked: string[] = [];
const saved: { name: string; blob: Blob }[] = [];

beforeEach(() => {
  described = () => Response.json(PASSED);
  file = () => new Response("(* PASSED *)\n", { headers: { "Content-Type": "text/plain" } });
  asked.length = 0;
  saved.length = 0;
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url);
    asked.push(url.pathname.split("/").at(-1) + url.search);
    return url.pathname.endsWith("/exports") ? described() : file();
  });
  let blob: Blob;
  URL.createObjectURL = (value) => {
    blob = value as Blob;
    return "blob:test";
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, blob });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(props: { runId?: string } = {}) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ExportMenu programId={PROGRAM} version={3} {...props} />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Export" }));
  return { user, dialog: await screen.findByRole("dialog", { name: "Export v3" }) };
}
const row = (name: string) => screen.findByRole("listitem", { name });

describe("ExportMenu", () => {
  it("shows the status before the files, and saves both under the API's names", async () => {
    const { user, dialog } = await open();
    const st = await row("Structured Text");
    const status = within(dialog).getByRole("region", { name: "Verification" });
    expect(status).toHaveTextContent("Verified");
    expect(status).toHaveTextContent("Level 3: Reference plant");
    expect(status).toHaveTextContent("Draft — requires engineer review");
    expect(status).toHaveTextContent(PASSED.verification.summary);
    expect(status.compareDocumentPosition(st)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(asked).toEqual(["exports"]);

    await user.click(within(st).getByRole("button", { name: "Download Structured Text" }));
    expect(await within(st).findByText("Downloaded motor-v3.st")).toBeInTheDocument();
    const xml = await row("PLCopen XML");
    await user.click(within(xml).getByRole("button", { name: "Download PLCopen XML" }));
    expect(await within(xml).findByText("Downloaded motor-v3.plcopen.xml")).toBeInTheDocument();
    expect(asked.slice(1)).toEqual(["export?format=st", "export?format=plcopen-xml"]);
    expect(saved.map((s) => s.name)).toEqual(["motor-v3.st", "motor-v3.plcopen.xml"]);
    expect(await saved[0].blob.text()).toBe("(* PASSED *)\n");
  });

  it.each([
    ["failed", FAILED, "danger", "Failed"],
    ["not verified", NOT_VERIFIED, "warning", "Not verified"],
  ])("offers a %s program, and never in green", async (_, exports, tone, word) => {
    described = () => Response.json(exports);
    const { dialog } = await open();
    await row("Structured Text");
    const status = within(dialog).getByRole("region", { name: "Verification" });
    expect(within(status).getByText(word).closest("[data-tone]")).toHaveAttribute(
      "data-tone",
      tone,
    );
    expect(dialog.querySelector('[data-tone="success"]')).toBeNull();
    expect(status).toHaveTextContent(exports.verification.summary);
    expect(within(dialog).getAllByRole("button", { name: /^Download / })).toHaveLength(2);
  });

  it("does not offer a format that the program does not have, and says why", async () => {
    described = () =>
      Response.json({
        ...PASSED,
        formats: [
          PASSED.formats[0],
          {
            ...PASSED.formats[1],
            available: false,
            reasons: [
              { code: "direct_address", message: "The logic uses the address %IX0.0.", line: 12 },
              { code: "pragma", message: "It has a pragma.", line: null },
            ],
          },
        ],
      });
    await open();
    const xml = await row("PLCopen XML");
    expect(within(xml).queryByRole("button")).toBeNull();
    expect(xml).toHaveTextContent("Not available for this program");
    expect(
      within(xml)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Line 12: The logic uses the address %IX0.0.", "It has a pragma."]);
  });

  it("never suggests that the ladder is exported, or that a tool will import the file", async () => {
    described = () => Response.json({ ...PASSED, written_as: "ladder", scripted: true });
    const { dialog } = await open();
    await row("Structured Text");
    expect(dialog).toHaveTextContent("Both files hold Structured Text. The ladder is not in them.");
    expect(dialog).toHaveTextContent("Scripted model");
    expect(dialog).toHaveTextContent("link every point there before use");
    expect(dialog).not.toHaveTextContent(/codesys/i);
  });

  it("says when another run than the one on the page decides", async () => {
    const { dialog } = await open({ runId: "another-run" });
    await row("Structured Text");
    expect(dialog).toHaveTextContent("This is not the run on this page.");
    expect(within(dialog).getByRole("link", { name: "Open its report" })).toHaveAttribute(
      "href",
      `/reports/${RUN}`,
    );
  });

  it("says nothing of the kind on the page of that run", async () => {
    const { dialog } = await open({ runId: RUN });
    await row("Structured Text");
    expect(dialog).toHaveTextContent("From the run of 21 Dec 2026");
    expect(dialog).not.toHaveTextContent("not the run on this page");
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("offers no file without its status", async () => {
    described = envelope(404, "not_found", "This program does not exist.");
    const { dialog } = await open();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This program does not exist.",
    );
    expect(within(dialog).queryByRole("button", { name: /^Download/ })).toBeNull();
  });

  it("shows a refused download's reasons in place of its button", async () => {
    file = envelope(409, "conflict", "This program cannot be exported as PLCopen XML.", {
      details: [{ code: "pragma", message: "It has a pragma.", line: 4 }],
    });
    const { user } = await open();
    const xml = await row("PLCopen XML");
    await user.click(within(xml).getByRole("button"));
    expect(await within(xml).findByText("Line 4: It has a pragma.")).toBeInTheDocument();
    expect(within(xml).queryByRole("button")).toBeNull();
    expect(saved).toEqual([]);
  });

  it("says when to try again after a rate limit, and can", async () => {
    const works = file;
    file = envelope(429, "rate_limited", "Too many export requests.", {
      headers: { "Retry-After": "40" },
    });
    const { user } = await open();
    const st = await row("Structured Text");
    await user.click(within(st).getByRole("button"));
    expect(await within(st).findByRole("alert")).toHaveTextContent(
      "Too many export requests. Try again in 40 s.",
    );
    file = works;
    await user.click(within(st).getByRole("button"));
    expect(await within(st).findByText("Downloaded motor-v3.st")).toBeInTheDocument();
    expect(within(st).queryByRole("alert")).toBeNull();
  });

  it("downloads once per click while a file is on its way", async () => {
    let send = (_: Response) => {};
    file = () => new Promise<Response>((resolve) => (send = resolve));
    const { user } = await open();
    const st = await row("Structured Text");
    await user.click(within(st).getByRole("button"));
    const busy = within(st).getByRole("button", { name: "Downloading… Structured Text" });
    expect(busy).toHaveFocus();
    await user.click(busy);
    send(new Response("text"));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked).toEqual(["exports", "export?format=st"]);
  });

  it("reads the status again at every opening", async () => {
    described = () => Response.json(NOT_VERIFIED);
    const { user } = await open();
    await row("Structured Text");
    await user.keyboard("{Escape}");
    const button = screen.getByRole("button", { name: "Export" });
    await waitFor(() => expect(button).toHaveFocus());
    described = () => Response.json(PASSED);
    await user.click(button);
    expect(await screen.findByText(PASSED.verification.summary)).toBeInTheDocument();
    expect(screen.queryByText(NOT_VERIFIED.verification.summary)).toBeNull();
  });
});
