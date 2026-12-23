import type { PlantDetail, PlantList, Trace } from "@aiplc/ts-contracts";
import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import plantsList from "../../../e2e/fixtures/plants/plants.json";
import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankEstop from "../../../e2e/fixtures/plants/tank-fill-drain.estop-mid-fill.trace.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";
import tankStuck from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

import { plantModel } from "@/components/plant/plant-model";
import { SETTLING } from "@/components/plant/settling-fixture";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/errors";

import { PlantCatalogue } from "./plant-catalogue";
import { PlantDetailScreen } from "./plant-detail";
import { ioRole, ScenariosTab } from "./plant-tabs";

// Every state of the plant screens (design spec §11.2–11.3), from responses recorded from the
// real API (e2e/fixtures/plants). A reply is a value, an error, or "pending" (never answers).
type Reply = unknown;
const replies = vi.hoisted(() => ({
  list: undefined as unknown,
  detail: undefined as unknown,
  traces: {} as Record<string, unknown>,
}));
const PENDING = "pending";

function answer<T>(reply: Reply): Promise<T> {
  if (reply === PENDING) return new Promise(() => {});
  if (reply instanceof Error) return Promise.reject(reply);
  return Promise.resolve(reply as T);
}

vi.mock("@/lib/api/plants", () => ({
  plantsQuery: queryOptions({
    queryKey: ["plants", "list"] as const,
    queryFn: () => answer<PlantList>(replies.list),
  }),
  plantQuery: (id: string) =>
    queryOptions({
      queryKey: ["plants", "detail", id] as const,
      queryFn: () => answer<PlantDetail>(replies.detail),
    }),
  referenceTraceQuery: (id: string, version: string, scenario: string) =>
    queryOptions({
      queryKey: ["plants", "reference-trace", id, version, scenario] as const,
      queryFn: () => answer<Trace>(replies.traces[scenario]),
    }),
}));

const nav = vi.hoisted(() => ({ search: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/plants/tank-fill-drain",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({
    children,
    breadcrumb,
    statusBar,
  }: {
    children: ReactNode;
    breadcrumb?: ReactNode;
    statusBar?: ReactNode;
  }) => (
    <div>
      <nav aria-label="Breadcrumb">{breadcrumb}</nav>
      <main>{children}</main>
      {statusBar}
    </div>
  ),
}));

const TANK = tankDetail as unknown as PlantDetail;
const error = (code: "network_error" | "not_found" | "internal_error", status: number | null) =>
  new ApiError({
    code,
    message:
      code === "not_found" ? "There is no plant 'no-such-plant'." : "The API did not answer.",
    status,
    retryable: code !== "not_found",
    requestId: "e641cfc3a7064e7f8aeddcbb6df5d0eb",
  });

function renderWith(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  replies.list = plantsList;
  replies.detail = TANK;
  replies.traces = {
    normal: tankNormal,
    "stuck-high-switch": tankStuck,
    "estop-mid-fill": tankEstop,
  };
  nav.search = "";
  nav.push.mockReset();
  nav.replace.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("/plants catalogue", () => {
  it("lists every plant with its I/O count, scenarios and version", async () => {
    renderWith(<PlantCatalogue />);
    await screen.findByRole("link", { name: "Tank fill and drain" });
    const table = screen.getByRole("table", { name: "Plants" });
    for (const p of (plantsList as PlantList).items) {
      const link = within(table).getByRole("link", { name: p.name });
      expect(link).toHaveAttribute("href", `/plants/${p.id}`);
      const row = link.closest("tr")!;
      expect(row).toHaveTextContent(String(p.io_count));
      for (const s of p.scenarios) expect(row).toHaveTextContent(s.id);
      expect(row.getAttribute("aria-selected")).toBeNull();
    }
  });

  it("writes where a scenario starts, only when that is not the plant's rest state", async () => {
    const [plant] = plantsList.items;
    const [first] = plant.scenarios;
    const auto = { ...first, id: "auto", initial: { inputs: { MODE_SEL: true }, levels_l: {} } };
    replies.list = { ...plantsList, items: [{ ...plant, scenarios: [first, auto] }] };
    renderWith(<PlantCatalogue />);
    expect(await screen.findByText("Starts with MODE_SEL = true")).toBeVisible();
    expect(screen.getAllByText(/Starts with/)).toHaveLength(1);
  });

  it("opens a plant from anywhere on its row", async () => {
    renderWith(<PlantCatalogue />);
    const link = await screen.findByRole("link", { name: "Tank fill and drain" });
    fireEvent.click(link.closest("tr")!.querySelector("td:nth-child(2)")!);
    expect(nav.push).toHaveBeenCalledWith("/plants/tank-fill-drain");
  });

  it("shows skeleton rows while loading", () => {
    replies.list = PENDING;
    renderWith(<PlantCatalogue />);
    expect(screen.getAllByTestId("catalogue-skeleton")).toHaveLength(3);
  });

  it("shows the error with its request id and a retry", async () => {
    replies.list = error("network_error", null);
    renderWith(<PlantCatalogue />);
    expect(await screen.findByText("Could not load the plants")).toBeInTheDocument();
    expect(screen.getByText("e641cfc3a7064e7f8aeddcbb6df5d0eb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("explains an empty catalogue and how to add a plant", async () => {
    replies.list = { items: [] };
    renderWith(<PlantCatalogue />);
    expect(await screen.findByText("No plants loaded")).toBeInTheDocument();
    expect(screen.getByText("plants/README.md")).toBeInTheDocument();
  });

  it("says when the browser is offline", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    renderWith(<PlantCatalogue />);
    await screen.findByRole("table", { name: "Plants" });
    expect(screen.getByRole("contentinfo", { name: "Status" })).toHaveTextContent("Offline");
  });
});

describe("plant tabs", () => {
  it("says which operator inputs are wired normally closed", () => {
    const plant = plantModel(SETTLING);
    const role = (tag: string) => ioRole(plant.io.get(tag)!, plant);
    expect(role("START_PB")).toBe("operator");
    expect(role("STOP_PB")).toBe("operator, normally closed");
    expect(role("ESTOP")).toBe("E-stop, normally closed");
    expect(role("TURBIDITY")).toBe("plant");
    expect(role("AIR_PUMP")).toBe("actuator");
  });

  it("shows where a scenario starts, only when it says so", () => {
    render(<ScenariosTab plant={plantModel(SETTLING)} scenario="plain" onPlay={() => {}} />);
    const row = (id: string) => document.querySelector(`[data-scenario="${id}"]`)!;
    expect(row("auto")).toHaveTextContent("Starts with MODE_SEL = true, T2 at 6.5 L");
    expect(row("auto")).toHaveTextContent("5.0 s press STOP_PB 0.5 s");
    expect(row("plain")).not.toHaveTextContent("Starts with");
  });
});

describe("/plants/[id]", () => {
  it("shows the plant, plays its golden trace and keeps every view on the cursor", async () => {
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    expect(await screen.findByRole("heading", { name: "Tank fill and drain" })).toBeInTheDocument();
    await screen.findByRole("group", { name: /^Trace plot/ });
    expect(screen.getByRole("combobox", { name: "Scenario" })).toHaveTextContent("normal");
    expect(screen.getByTestId("golden-result")).toHaveTextContent("Golden passed");
    // jsdom's window is 1024 px wide, so the tally is in the badge's name, not beside it.
    expect(screen.getByTestId("golden-result")).toHaveAccessibleName(
      /^Golden passed: \d+ passed · \d+ not triggered$/,
    );
    expect(screen.queryByTestId("golden-tally")).toBeNull();
    // Provenance of the trace being played.
    expect(document.querySelector('[data-part="provenance"]')).toHaveTextContent("strucpp 1.0.0");

    const plot = screen.getByRole("group", { name: /^Trace plot/ });
    fireEvent.keyDown(plot, { key: "ArrowRight", shiftKey: true });
    const status = screen.getByTestId("status-playback");
    expect(status).toHaveTextContent("Paused · normal · 1.00 s");
    expect(
      screen.getByRole("img", { name: /^Tank fill and drain at 1\.00 s/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "At 1.00 s" })).toBeInTheDocument();
  });

  it("lists the I/O map, scenarios and the fixed safety rules", async () => {
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    await screen.findByRole("group", { name: /^Trace plot/ });
    const io = screen.getByRole("table", { name: "I/O map" });
    for (const p of TANK.definition.io) expect(within(io).getByText(p.tag)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Scenarios and faults/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Scenarios and faults/ }));
    const scenarios = await screen.findByRole("table", { name: "Scenarios" });
    expect(within(scenarios).getAllByRole("row")).toHaveLength(
      TANK.definition.scenarios.length + 1,
    );
    fireEvent.click(within(scenarios).getByRole("button", { name: "Play stuck-high-switch" }));
    expect(nav.replace).toHaveBeenCalledWith("/plants/tank-fill-drain?scenario=stuck-high-switch", {
      scroll: false,
    });
  });

  it("marks a rule with no checks as not triggered, never passed", async () => {
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    await screen.findByRole("group", { name: /^Trace plot/ });
    const tab = screen.getByRole("tab", { name: /Assertions/ });
    fireEvent.mouseDown(tab);
    const table = await screen.findByRole("table", { name: "Assertions" });
    const results = new Map((tankNormal as Trace).assertions.map((a) => [a.id, a]));
    for (const id of [
      ...TANK.definition.assertions.map((a) => a.id),
      ...TANK.safety_rules.map((r) => r.id),
    ]) {
      const row = table.querySelector(`[data-rule="${id}"]`)!;
      const r = results.get(id);
      const expected = !r
        ? "Not in this scenario"
        : r.status === "failed"
          ? "Failed"
          : r.checks
            ? "Passed"
            : "Not triggered";
      expect(row, id).toHaveTextContent(expected);
    }
    expect(within(table).getByText("Fixed safety rules")).toBeInTheDocument();
    expect(
      within(table).getByText("Applied to every run · cannot be edited or removed"),
    ).toBeInTheDocument();
    expect(table.querySelectorAll('[data-fixed="true"]')).toHaveLength(TANK.safety_rules.length);
  });

  it("marks injected faults in the plant, the trace and the I/O map", async () => {
    nav.search = "scenario=stuck-high-switch";
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    const plot = await screen.findByRole("group", { name: /^Trace plot/ });
    expect(screen.getByText("1 fault injected")).toBeInTheDocument();
    fireEvent.keyDown(plot, { key: "End" });
    expect(
      screen.getByRole("img", {
        name: /LS high reads FALSE, fault injected: stuck at FALSE, should read TRUE/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("should have read")).toBeInTheDocument();
    const io = screen.getByRole("table", { name: "I/O map" });
    expect(io.querySelector('[data-tag="LS_HIGH"]')).toHaveTextContent("FAULT INJECTED");
  });

  it("shows skeletons while the plant loads", () => {
    replies.detail = PENDING;
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    expect(screen.getByLabelText("Loading the plant")).toHaveAttribute("aria-busy", "true");
  });

  it("says when there is no such plant, with no retry and a way back", async () => {
    replies.detail = error("not_found", 404);
    renderWith(<PlantDetailScreen plantId="no-such-plant" />);
    expect(await screen.findByText("No plant called “no-such-plant”")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.getByRole("link", { name: "All plants" })).toHaveAttribute("href", "/plants");
  });

  it("offers the plant's scenarios when the scenario does not exist", async () => {
    nav.search = "scenario=bottling";
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    expect(await screen.findByText(/No scenario called/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "estop-mid-fill" }));
    expect(nav.replace).toHaveBeenCalledWith("/plants/tank-fill-drain?scenario=estop-mid-fill", {
      scroll: false,
    });
    // The definition and its tabs stay.
    expect(screen.getByRole("table", { name: "I/O map" })).toBeInTheDocument();
  });

  it("keeps the definition when the trace fails, with a retry", async () => {
    replies.traces.normal = error("internal_error", 500);
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    expect(await screen.findByText("Could not load the trace for normal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "I/O map" })).toBeInTheDocument();
  });

  it("writes the tally beside the result on a wide screen", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    expect(await screen.findByTestId("golden-tally")).toHaveTextContent(
      /^\d+ passed · \d+ not triggered$/,
    );
  });

  it("says offline what still works", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    await screen.findByRole("group", { name: /^Trace plot/ });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Offline. The plant and the normal trace are kept in this browser and still play. Other scenarios need the API.",
    );
  });

  it("restarts playback at 0 for a new scenario", async () => {
    const { rerender } = renderWith(<PlantDetailScreen plantId="tank-fill-drain" />);
    const plot = await screen.findByRole("group", { name: /^Trace plot/ });
    fireEvent.keyDown(plot, { key: "End" });
    nav.search = "scenario=estop-mid-fill";
    await act(async () => {
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <PlantDetailScreen plantId="tank-fill-drain" />
          </TooltipProvider>
        </QueryClientProvider>,
      );
    });
    await screen.findByRole("group", { name: /^Trace plot/ });
    expect(await screen.findByTestId("status-playback")).toHaveTextContent(
      "estop-mid-fill · 0.00 s",
    );
  });
});
