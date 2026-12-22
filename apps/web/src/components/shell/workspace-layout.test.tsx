import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { WORKSPACE_LAYOUT_STORAGE_KEY } from "./use-workspace-layout";
import {
  useWorkspacePanels,
  WorkspaceLayout,
  WorkspacePane,
  WorkspacePaneOpener,
  type WorkspaceLayoutProps,
} from "./workspace-layout";

// The workspace layout (design spec §3, §4, §7, §13.1): pixel pane sizes, collapse, shortcuts,
// saved sizes and the narrow view. jsdom has no layout engine, so these tests check behaviour
// and state; sizes are checked in use-workspace-layout.test.ts.

const KEY = WORKSPACE_LAYOUT_STORAGE_KEY;

/** A matchMedia whose answers the test sets, with change events. */
function mockViewport(width: number) {
  const listeners = new Set<() => void>();
  let current = width;
  const evaluate = (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    if (min) return current >= Number(min[1]);
    if (max) return current <= Number(max[1]);
    return false;
  };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return evaluate(query);
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return {
    resize(next: number) {
      current = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

/**
 * A small flex layout for jsdom, which measures everything as 0: the group is `screen.width` by
 * `screen.height`, separators are 1 px, and panels share their group as the library's styles say
 * (a pixel flex-basis, else flex-grow). Enough for the library to resolve pixel sizes.
 */
const screenSize = { width: 1396, height: 800 };

function measure(element: HTMLElement): { width: number; height: number } {
  if (element.hasAttribute("data-group")) {
    const panel = element.parentElement?.closest<HTMLElement>("[data-panel]");
    return panel ? measure(panel) : { ...screenSize };
  }
  const group = element.parentElement;
  if (!group?.hasAttribute("data-group")) {
    return group ? measure(group) : { ...screenSize };
  }
  const box = measure(group);
  const vertical = group.style.flexFlow.includes("column");
  const along = vertical ? box.height : box.width;
  const across = vertical ? box.width : box.height;
  const result = (size: number) =>
    vertical ? { width: across, height: size } : { width: size, height: across };
  if (element.getAttribute("role") === "separator") return result(1);
  const children = [...group.children] as HTMLElement[];
  const panels = children.filter((child) => child.hasAttribute("data-panel"));
  const isFixed = (panel: HTMLElement) =>
    panel.style.flexGrow === "" && panel.style.flexBasis.endsWith("px");
  const grow = (panel: HTMLElement) =>
    panel.style.flexGrow === "" ? 1 : Number(panel.style.flexGrow);
  if (isFixed(element)) return result(Number.parseFloat(element.style.flexBasis));
  const fixed = panels
    .filter(isFixed)
    .reduce((sum, p) => sum + Number.parseFloat(p.style.flexBasis), 0);
  const flexible = panels.filter((p) => !isFixed(p));
  const total = flexible.reduce((sum, p) => sum + grow(p), 0) || 1;
  const free = along - (children.length - panels.length) - fixed;
  return result((free * grow(element)) / total);
}

/** Where an element starts: after the panels and separators before it in its group. */
function position(element: HTMLElement): { x: number; y: number } {
  const group = element.parentElement;
  if (!group) return { x: 0, y: 0 };
  const origin = position(group);
  if (!group.hasAttribute("data-group")) return origin;
  const vertical = group.style.flexFlow.includes("column");
  let offset = 0;
  for (const sibling of group.children) {
    if (sibling === element) break;
    const size = measure(sibling as HTMLElement);
    offset += vertical ? size.height : size.width;
  }
  return vertical ? { x: origin.x, y: origin.y + offset } : { x: origin.x + offset, y: origin.y };
}

const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>();

function installLayout(width: number, height = 800) {
  screenSize.width = width;
  screenSize.height = height;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const { width: w, height: h } = measure(this);
    const { x, y } = position(this);
    return { x, y, top: y, left: x, right: x + w, bottom: y + h, width: w, height: h, toJSON() {} };
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return measure(this).width;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return measure(this).height;
  });
  observers.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      entry = { callback: (() => {}) as ResizeObserverCallback, targets: new Set<Element>() };
      constructor(callback: ResizeObserverCallback) {
        this.entry.callback = callback;
        observers.add(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.add(target);
      }
      unobserve(target: Element) {
        this.entry.targets.delete(target);
      }
      disconnect() {
        this.entry.targets.clear();
      }
    },
  );
}

/** The window (less the 44 px rail) changes width: every observer hears about it. */
function resizeScreen(width: number) {
  screenSize.width = width;
  act(() => {
    for (const { callback, targets } of observers) {
      const entries = [...targets].map((target) => {
        const { width: w, height: h } = measure(target as HTMLElement);
        const box = [{ inlineSize: w, blockSize: h }];
        return {
          target,
          contentRect: { width: w, height: h },
          borderBoxSize: box,
          contentBoxSize: box,
        };
      });
      if (entries.length > 0)
        callback(entries as unknown as ResizeObserverEntry[], {} as ResizeObserver);
    }
  });
}

/** A pane's rendered size along its group, in whole pixels. */
function paneSize(id: string): number {
  const element = document.getElementById(id)!;
  const vertical = element.parentElement!.style.flexFlow.includes("column");
  const { width, height } = measure(element);
  return Math.round(vertical ? height : width);
}

function saved() {
  const raw = localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as Record<string, { size: number; collapsed: boolean }>) : null;
}

async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  });
}

function Workspace(props: Partial<WorkspaceLayoutProps>) {
  return (
    <TooltipProvider>
      <WorkspaceLayout
        left={
          <WorkspacePane title="Program" pane="left">
            <button type="button">START_PB %IX0.0</button>
          </WorkspacePane>
        }
        centre={
          <WorkspacePane title="motor_start_stop.st">
            <p>MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB;</p>
          </WorkspacePane>
        }
        bottom={
          <WorkspacePane title="Evidence" pane="bottom">
            <button type="button">A1 The motor starts within 0.5 s of START.</button>
          </WorkspacePane>
        }
        right={
          <WorkspacePane title="Runs" pane="right">
            <button type="button">v3 · Motor start/stop</button>
          </WorkspacePane>
        }
        {...props}
      />
    </TooltipProvider>
  );
}

const toggle = (pane: RegExp) => screen.getByRole("button", { name: pane });

function pressShortcut(digit: 1 | 2 | 3, target: Element | Document = document.body) {
  fireEvent.keyDown(target, { code: `Digit${digit}`, key: "!", ctrlKey: true, shiftKey: true });
}

beforeEach(() => {
  localStorage.clear();
  installLayout(1396); // a 1440 px window less the 44 px navigation rail
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WorkspaceLayout on a wide screen", () => {
  it("shows the three panes and the editor with a collapse button on each pane", () => {
    mockViewport(1440);
    render(<Workspace />);
    expect(screen.getByRole("region", { name: "Program" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "motor_start_stop.st" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Evidence" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Runs" })).toBeInTheDocument();
    for (const name of ["Program", "Evidence", "Runs"]) {
      expect(toggle(new RegExp(`Collapse the ${name} pane`))).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    }
    expect(toggle(/Collapse the Program pane/)).toHaveAttribute(
      "aria-keyshortcuts",
      "Ctrl+Shift+1",
    );
    expect(toggle(/Collapse the Evidence pane/)).toHaveAttribute(
      "aria-keyshortcuts",
      "Ctrl+Shift+2",
    );
    expect(toggle(/Collapse the Runs pane/)).toHaveAttribute("aria-keyshortcuts", "Ctrl+Shift+3");
    expect(toggle(/Collapse the Runs pane/)).toHaveAttribute("aria-controls", "workspace-right");
  });

  it("puts the dock under the editor and keeps the right pane at full height", () => {
    mockViewport(1440);
    render(<Workspace />);
    const centre = document.getElementById("workspace-centre")!;
    expect(centre).toContainElement(document.getElementById("workspace-bottom"));
    expect(centre).not.toContainElement(document.getElementById("workspace-right"));
    expect(screen.getByRole("separator", { name: "Resize the Program pane" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize the Evidence pane" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize the Runs pane" })).toBeInTheDocument();
  });

  it("names panes from the labels prop (the agent pane from F5)", () => {
    mockViewport(1440);
    render(<Workspace labels={{ right: "Agent" }} />);
    expect(toggle(/Collapse the Agent pane/)).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize the Agent pane" })).toBeInTheDocument();
  });

  it("collapses and expands a pane with its button, and takes its content out of the tab order", () => {
    mockViewport(1440);
    render(<Workspace />);
    fireEvent.click(toggle(/Collapse the Runs pane/));
    expect(toggle(/Expand the Runs pane/)).toHaveAttribute("aria-expanded", "false");
    expect(
      screen
        .getByRole("button", { name: "v3 · Motor start/stop", hidden: true })
        .closest("[inert]"),
    ).not.toBeNull();
    fireEvent.click(toggle(/Expand the Runs pane/));
    expect(toggle(/Collapse the Runs pane/)).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", { name: "v3 · Motor start/stop" }).closest("[inert]"),
    ).toBeNull();
  });

  it("toggles the panes with Ctrl Shift 1, 2 and 3", () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(1);
    expect(toggle(/Expand the Program pane/)).toBeInTheDocument();
    pressShortcut(2);
    expect(toggle(/Expand the Evidence pane/)).toBeInTheDocument();
    pressShortcut(3);
    expect(toggle(/Expand the Runs pane/)).toBeInTheDocument();
    pressShortcut(1);
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
  });

  it("takes the shortcut inside the code editor too", () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(3, screen.getByText(/MOTOR := /));
    expect(toggle(/Expand the Runs pane/)).toBeInTheDocument();
  });

  it("leaves the shortcut to an open dialog", () => {
    mockViewport(1440);
    render(
      <>
        <Workspace />
        <div role="dialog" aria-label="Save version">
          <input aria-label="Label" />
        </div>
      </>,
    );
    pressShortcut(1, screen.getByRole("textbox", { name: "Label" }));
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
  });

  it("ignores a repeated key press held down", () => {
    mockViewport(1440);
    render(<Workspace />);
    fireEvent.keyDown(document.body, {
      code: "Digit1",
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
    });
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
  });

  it("moves focus to the centre when the pane holding it collapses", () => {
    mockViewport(1440);
    render(<Workspace />);
    const button = toggle(/Collapse the Program pane/);
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(
      document.getElementById("workspace-centre")!.querySelector("[tabindex='-1']"),
    );
  });

  it("keeps focus on the dock's bar when the dock collapses", () => {
    mockViewport(1440);
    render(<Workspace />);
    const button = toggle(/Collapse the Evidence pane/);
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(toggle(/Expand the Evidence pane/));
    expect(screen.getByRole("heading", { name: "Evidence" }).closest("[inert]")).toBeNull();
    expect(
      screen.getByRole("button", { name: /A1 The motor starts/, hidden: true }).closest("[inert]"),
    ).not.toBeNull();
  });

  it("gives buttons elsewhere the collapse state and actions", () => {
    mockViewport(1440);
    function RunsButton() {
      const panels = useWorkspacePanels();
      return (
        <button type="button" onClick={() => panels?.toggle("right")}>
          {panels?.collapsed.right ? "Show runs" : "Hide runs"}
        </button>
      );
    }
    render(<Workspace centre={<RunsButton />} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide runs" }));
    expect(screen.getByRole("button", { name: "Show runs" })).toBeInTheDocument();
    expect(toggle(/Expand the Runs pane/)).toBeInTheDocument();
  });

  it("returns null from useWorkspacePanels outside a workspace", () => {
    function Probe() {
      return <p>{useWorkspacePanels() === null ? "No workspace" : "In a workspace"}</p>;
    }
    render(<Probe />);
    expect(screen.getByText("No workspace")).toBeInTheDocument();
  });
});

describe("pane sizes", () => {
  it("opens at the design spec's sizes on a 1440 px window", () => {
    mockViewport(1440);
    render(<Workspace />);
    expect(paneSize("workspace-left")).toBe(264);
    expect(paneSize("workspace-right")).toBe(384);
    expect(paneSize("workspace-centre")).toBe(1396 - 264 - 384 - 2);
    expect(paneSize("workspace-bottom")).toBe(236);
  });

  it("opens at the spec's 1360 px sizes at 1360 px and below", () => {
    mockViewport(1360);
    installLayout(1316);
    render(<Workspace />);
    expect(paneSize("workspace-left")).toBe(232);
    expect(paneSize("workspace-right")).toBe(344);
    expect(paneSize("workspace-centre")).toBe(1316 - 232 - 344 - 2);
  });

  it("keeps the side panes' width on a wide monitor and gives the centre the rest", () => {
    mockViewport(2560);
    installLayout(2516);
    render(<Workspace />);
    expect(paneSize("workspace-left")).toBe(264);
    expect(paneSize("workspace-right")).toBe(384);
    expect(paneSize("workspace-centre")).toBe(2516 - 264 - 384 - 2);
  });

  it("keeps the side panes' width when the window grows", () => {
    mockViewport(1440);
    render(<Workspace />);
    resizeScreen(2516);
    expect(paneSize("workspace-left")).toBe(264);
    expect(paneSize("workspace-right")).toBe(384);
    expect(paneSize("workspace-centre")).toBe(2516 - 264 - 384 - 2);
  });

  it("collapses the side panes to nothing and the dock to its 33 px bar", () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(1);
    pressShortcut(2);
    pressShortcut(3);
    expect(paneSize("workspace-left")).toBe(0);
    expect(paneSize("workspace-right")).toBe(0);
    expect(paneSize("workspace-bottom")).toBe(33);
    expect(paneSize("workspace-centre")).toBe(1396 - 2);
  });

  it("expands a pane back to the size it had", () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(3);
    expect(paneSize("workspace-right")).toBe(0);
    pressShortcut(3);
    expect(paneSize("workspace-right")).toBe(384);
    expect(paneSize("workspace-left")).toBe(264);
  });
});

describe("saved layout", () => {
  it("saves a collapse and opens with it next time", async () => {
    mockViewport(1440);
    const { unmount } = render(<Workspace />);
    fireEvent.click(toggle(/Collapse the Program pane/));
    await nextFrame();
    expect(saved()).toMatchObject({ version: 1, left: { collapsed: true, size: 264 } });
    unmount();
    render(<Workspace />);
    expect(toggle(/Expand the Program pane/)).toBeInTheDocument();
    expect(toggle(/Collapse the Runs pane/)).toBeInTheDocument();
  });

  it("restores a collapsed pane to its saved open size", async () => {
    mockViewport(1440);
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, bottom: { size: 300, collapsed: true } }),
    );
    render(<Workspace />);
    expect(toggle(/Expand the Evidence pane/)).toBeInTheDocument();
    expect(paneSize("workspace-bottom")).toBe(33);
    fireEvent.click(toggle(/Expand the Evidence pane/));
    expect(toggle(/Collapse the Evidence pane/)).toBeInTheDocument();
    expect(paneSize("workspace-bottom")).toBe(300);
  });

  it("opens at the saved sizes", () => {
    mockViewport(1440);
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        left: { size: 300, collapsed: false },
        right: { size: 450, collapsed: false },
        bottom: { size: 180, collapsed: false },
      }),
    );
    render(<Workspace />);
    expect(paneSize("workspace-left")).toBe(300);
    expect(paneSize("workspace-right")).toBe(450);
    expect(paneSize("workspace-bottom")).toBe(180);
  });

  it("saves nothing until the user changes something", () => {
    mockViewport(1440);
    render(<Workspace />);
    expect(saved()).toBeNull();
  });

  it("saves nothing with storageKey null", async () => {
    mockViewport(1440);
    render(<Workspace storageKey={null} />);
    fireEvent.click(toggle(/Collapse the Program pane/));
    await nextFrame();
    expect(localStorage.length).toBe(0);
  });

  it("keeps separate layouts under separate keys", async () => {
    mockViewport(1440);
    render(<Workspace storageKey="zoralogic-workbench-layout" />);
    fireEvent.click(toggle(/Collapse the Runs pane/));
    await nextFrame();
    expect(saved()).toBeNull();
    expect(localStorage.getItem("zoralogic-workbench-layout")).toContain('"right"');
  });
});

describe("narrower screens", () => {
  it("starts the right pane collapsed below 1280 px and does not save that", async () => {
    mockViewport(1200);
    render(<Workspace />);
    expect(toggle(/Expand the Runs pane/)).toBeInTheDocument();
    fireEvent.click(toggle(/Collapse the Program pane/));
    await nextFrame();
    expect(saved()).toMatchObject({ left: { collapsed: true } });
    expect(saved()).not.toHaveProperty("right");
  });

  it("opens the right pane below 1280 px when it was saved open", () => {
    mockViewport(1200);
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, right: { size: 400, collapsed: false } }),
    );
    render(<Workspace />);
    expect(toggle(/Collapse the Runs pane/)).toBeInTheDocument();
  });

  it("opens the right pane as a sheet where the three panes do not fit", async () => {
    mockViewport(1024);
    installLayout(980); // a 1024 px window less the 44 px navigation rail
    render(<Workspace top={<WorkspacePaneOpener pane="right" />} />);
    const opener = screen.getByRole("button", { name: "Runs" });
    expect(opener).toHaveAttribute("aria-expanded", "false");
    opener.focus();
    fireEvent.click(opener);
    const sheet = screen.getByRole("dialog", { name: "Runs" });
    expect(sheet).toHaveFocus();
    expect(opener).toHaveAttribute("aria-expanded", "true");
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
    expect(paneSize("workspace-right")).toBe(0);
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    // Ctrl Shift 3 works from inside the sheet too.
    pressShortcut(3);
    pressShortcut(3, screen.getByRole("dialog", { name: "Runs" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await nextFrame();
    expect(saved()).toBeNull();
  });

  it("puts the right pane away when the window narrows, and back when there is room", () => {
    mockViewport(1440);
    render(<Workspace />);
    resizeScreen(980);
    expect(paneSize("workspace-right")).toBe(0);
    expect(screen.queryByRole("region", { name: "Runs" })).not.toBeInTheDocument();
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
    expect(paneSize("workspace-centre")).toBeGreaterThanOrEqual(480);
    resizeScreen(1396);
    expect(toggle(/Collapse the Runs pane/)).toBeInTheDocument();
    expect(paneSize("workspace-right")).toBe(384);
    expect(saved()).toBeNull();
  });

  it("does not bring back a right pane the user collapsed", async () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(3);
    await nextFrame();
    resizeScreen(980);
    resizeScreen(1396);
    expect(toggle(/Expand the Runs pane/)).toBeInTheDocument();
  });

  it("shows the narrow notice below 1024 px instead of the panes", () => {
    mockViewport(800);
    render(<Workspace />);
    expect(screen.getByText("This window is too narrow for the workspace")).toBeInTheDocument();
    expect(
      screen.getByText("Open on a larger screen to see traces and edit the program."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Program" })).not.toBeInTheDocument();
  });

  it("shows the screen's own narrow view when it gives one", () => {
    mockViewport(390);
    render(<Workspace narrow={<p>Run of v4: passed, 3 of 3 scenarios</p>} />);
    expect(screen.getByText("Run of v4: passed, 3 of 3 scenarios")).toBeInTheDocument();
    expect(
      screen.queryByText("This window is too narrow for the workspace"),
    ).not.toBeInTheDocument();
  });

  it("hides the panes without unmounting them when the window narrows, and ignores shortcuts", () => {
    const viewport = mockViewport(1440);
    render(<Workspace />);
    const program = screen.getByRole("button", { name: "START_PB %IX0.0" });
    viewport.resize(900);
    expect(screen.getByText("This window is too narrow for the workspace")).toBeInTheDocument();
    expect(program).toBeInTheDocument();
    expect(program.closest("[data-slot='workspace-layout']")).toHaveClass("hidden");
    pressShortcut(1);
    viewport.resize(1440);
    expect(
      screen.queryByText("This window is too narrow for the workspace"),
    ).not.toBeInTheDocument();
    expect(toggle(/Collapse the Program pane/)).toBeInTheDocument();
  });
});

describe("the dock during verification", () => {
  it("opens at 300 px, and grows to it when a run starts", () => {
    mockViewport(1440);
    const { rerender } = render(<Workspace />);
    expect(paneSize("workspace-bottom")).toBe(236);
    rerender(<Workspace verifying />);
    expect(paneSize("workspace-bottom")).toBe(300);
    rerender(<Workspace />);
    expect(paneSize("workspace-bottom")).toBe(300);
  });

  it("keeps the height the user chose", () => {
    mockViewport(1440);
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, bottom: { size: 180, collapsed: false } }),
    );
    render(<Workspace verifying />);
    expect(paneSize("workspace-bottom")).toBe(180);
  });

  it("does not save a height the layout gave it", async () => {
    mockViewport(1440);
    render(<Workspace />);
    pressShortcut(1);
    await nextFrame();
    expect(saved()).toHaveProperty("left");
    expect(saved()).not.toHaveProperty("bottom");
  });
});

describe("opening a collapsed pane from the bar above", () => {
  it("shows a named button while the pane is collapsed, and moves focus into the pane", async () => {
    mockViewport(1440);
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
      {},
    ] as unknown as DOMRectList);
    render(<Workspace top={<WorkspacePaneOpener pane="left" />} />);
    expect(screen.queryByRole("button", { name: "Program" })).not.toBeInTheDocument();
    pressShortcut(1);
    fireEvent.click(screen.getByRole("button", { name: "Program" }));
    await nextFrame();
    expect(screen.queryByRole("button", { name: "Program" })).not.toBeInTheDocument();
    expect(toggle(/Collapse the Program pane/)).toHaveFocus();
  });
});

describe("F6 between the regions", () => {
  // jsdom gives every element no boxes; what is on screen is checked in e2e/workspace.spec.ts.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
      {},
    ] as unknown as DOMRectList);
  });

  const regionOf = (element: Element | null) =>
    element?.closest("[data-workspace-region]")?.getAttribute("data-workspace-region");
  const pressF6 = (shiftKey = false) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "F6", shiftKey });
    return regionOf(document.activeElement);
  };

  it("goes round the regions in order, both ways", () => {
    mockViewport(1440);
    render(<Workspace top={<button type="button">Run</button>} />);
    expect([1, 2, 3, 4, 5, 6].map(() => pressF6())).toEqual([
      "top",
      "left",
      "editor",
      "bottom",
      "right",
      "top",
    ]);
    expect([1, 2, 3].map(() => pressF6(true))).toEqual(["right", "bottom", "editor"]);
  });

  it("goes from a separator to the pane beside it, not to the next separator", () => {
    mockViewport(1440);
    render(<Workspace top={<button type="button">Run</button>} />);
    const separator = (name: string) => screen.getByRole("separator", { name });
    separator("Resize the Program pane").focus();
    expect(pressF6()).toBe("editor");
    separator("Resize the Program pane").focus();
    expect(pressF6(true)).toBe("left");
    separator("Resize the Evidence pane").focus();
    expect(pressF6()).toBe("bottom");
    separator("Resize the Runs pane").focus();
    expect(pressF6()).toBe("right");
  });

  it("skips a collapsed side pane and stops at the collapsed dock's bar", () => {
    mockViewport(1440);
    render(<Workspace top={<button type="button">Run</button>} />);
    pressShortcut(1);
    pressShortcut(2);
    screen.getByRole("button", { name: "Run" }).focus();
    expect(pressF6()).toBe("editor");
    expect(pressF6()).toBe("bottom");
    expect(document.activeElement).toBe(toggle(/Expand the Evidence pane/));
  });

  it("returns to where focus last was in a pane", () => {
    mockViewport(1440);
    render(<Workspace top={<button type="button">Run</button>} />);
    const io = screen.getByRole("button", { name: "START_PB %IX0.0" });
    io.focus();
    pressF6();
    pressF6(true);
    expect(io).toHaveFocus();
  });

  it("leaves F6 to an open dialog", () => {
    mockViewport(1440);
    render(
      <>
        <Workspace />
        <div role="dialog" aria-label="Save version">
          <input aria-label="Label" />
        </div>
      </>,
    );
    const input = screen.getByRole("textbox", { name: "Label" });
    input.focus();
    pressF6();
    expect(input).toHaveFocus();
  });
});
