import { afterEach, describe, expect, it, vi } from "vitest";

import {
  initialLayout,
  minimumGroupWidth,
  paneForShortcut,
  parseSavedLayout,
  readSavedLayout,
  serializeLayout,
  WORKSPACE_CENTRE_MIN,
  WORKSPACE_PANE_SIZES,
  writeSavedLayout,
} from "./use-workspace-layout";

// Pane sizes, saved layout and shortcuts of the workspace (design spec §4 and §7).

describe("pane sizes", () => {
  it("are the design spec's pixel sizes", () => {
    expect(WORKSPACE_PANE_SIZES.left).toEqual({
      size: 264,
      compactSize: 232,
      min: 200,
      max: 360,
      collapsed: 0,
    });
    expect(WORKSPACE_PANE_SIZES.right).toEqual({
      size: 384,
      compactSize: 344,
      min: 320,
      max: 520,
      collapsed: 0,
    });
    expect(WORKSPACE_PANE_SIZES.bottom).toMatchObject({ size: 236, max: "60%", collapsed: 33 });
    expect(WORKSPACE_CENTRE_MIN).toBe(480);
  });
});

describe("parseSavedLayout", () => {
  it("reads every pane that was saved", () => {
    const raw = JSON.stringify({
      version: 1,
      left: { size: 300, collapsed: false },
      right: { size: 400, collapsed: true },
      bottom: { size: 180, collapsed: true },
    });
    expect(parseSavedLayout(raw)).toEqual({
      left: { size: 300, collapsed: false },
      right: { size: 400, collapsed: true },
      bottom: { size: 180, collapsed: true },
    });
  });

  it("keeps sizes inside each pane's limits", () => {
    const raw = JSON.stringify({
      version: 1,
      left: { size: 900, collapsed: false },
      right: { size: 10, collapsed: false },
      bottom: { size: 40, collapsed: false },
    });
    expect(parseSavedLayout(raw)).toEqual({
      left: { size: 360, collapsed: false },
      right: { size: 320, collapsed: false },
      bottom: { size: 120, collapsed: false },
    });
  });

  it.each([
    ["nothing saved", null],
    ["not JSON", "{left"],
    ["another version", JSON.stringify({ version: 2, left: { size: 300, collapsed: false } })],
    ["not an object", JSON.stringify([1, 2])],
  ])("treats %s as nothing saved", (_case, raw) => {
    expect(parseSavedLayout(raw)).toEqual({});
  });

  it("drops a pane whose entry is malformed and keeps the others", () => {
    const raw = JSON.stringify({
      version: 1,
      left: { size: "wide", collapsed: false },
      right: { size: Number.NaN, collapsed: false },
      bottom: { size: 200, collapsed: true },
    });
    expect(parseSavedLayout(raw)).toEqual({ bottom: { size: 200, collapsed: true } });
  });

  it("round-trips through serializeLayout", () => {
    const layout = {
      left: { size: 250, collapsed: true },
      bottom: { size: 300, collapsed: false },
    };
    expect(parseSavedLayout(serializeLayout(layout))).toEqual(layout);
  });
});

describe("initialLayout", () => {
  it("uses the 1440 px sizes on a wide screen, every pane open", () => {
    expect(initialLayout({}, { compact: false, rightOpen: true })).toEqual({
      left: { size: 264, collapsed: false },
      right: { size: 384, collapsed: false },
      bottom: { size: 236, collapsed: false },
    });
  });

  it("uses the 1360 px column of sizes at 1360 px and below", () => {
    expect(initialLayout({}, { compact: true, rightOpen: true })).toMatchObject({
      left: { size: 232 },
      right: { size: 344 },
    });
  });

  it("starts the right pane collapsed below 1280 px when nothing was saved for it", () => {
    expect(initialLayout({}, { compact: true, rightOpen: false }).right).toEqual({
      size: 344,
      collapsed: true,
    });
  });

  it("prefers what was saved over the defaults", () => {
    const saved = { right: { size: 450, collapsed: false }, left: { size: 210, collapsed: true } };
    expect(initialLayout(saved, { compact: true, rightOpen: false })).toEqual({
      left: { size: 210, collapsed: true },
      right: { size: 450, collapsed: false },
      bottom: { size: 236, collapsed: false },
    });
  });
});

describe("minimumGroupWidth", () => {
  it("adds the open panes' minimums, the centre and the two separators", () => {
    expect(minimumGroupWidth({ left: false, right: false })).toBe(200 + 480 + 320 + 2);
    expect(minimumGroupWidth({ left: false, right: true })).toBe(200 + 480 + 2);
    expect(minimumGroupWidth({ left: true, right: true })).toBe(480 + 2);
  });

  it("does not fit both side panes in a 1024 px window beside the 44 px rail", () => {
    expect(minimumGroupWidth({ left: false, right: false })).toBeGreaterThan(1024 - 44);
  });
});

describe("paneForShortcut", () => {
  const key = (
    code: string,
    mods: Partial<Record<"ctrlKey" | "shiftKey" | "altKey" | "metaKey", boolean>>,
  ) => ({
    code,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
  });

  it("maps Ctrl Shift 1, 2 and 3 to the left pane, the dock and the right pane", () => {
    expect(paneForShortcut(key("Digit1", { ctrlKey: true, shiftKey: true }))).toBe("left");
    expect(paneForShortcut(key("Digit2", { ctrlKey: true, shiftKey: true }))).toBe("bottom");
    expect(paneForShortcut(key("Digit3", { ctrlKey: true, shiftKey: true }))).toBe("right");
  });

  it.each([
    ["Ctrl 1 (switches browser tabs)", key("Digit1", { ctrlKey: true })],
    ["Shift 1", key("Digit1", { shiftKey: true })],
    ["Ctrl Shift Alt 1", key("Digit1", { ctrlKey: true, shiftKey: true, altKey: true })],
    ["⌘ Shift 3 (macOS screenshot)", key("Digit3", { metaKey: true, shiftKey: true })],
    ["Ctrl Shift 4", key("Digit4", { ctrlKey: true, shiftKey: true })],
    ["Ctrl Shift on the numeric keypad", key("Numpad1", { ctrlKey: true, shiftKey: true })],
  ])("ignores %s", (_case, event) => {
    expect(paneForShortcut(event)).toBeNull();
  });
});

describe("saved layout in localStorage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes and reads back", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    writeSavedLayout("k", { left: { size: 280, collapsed: false } });
    expect(readSavedLayout("k")).toEqual({ left: { size: 280, collapsed: false } });
  });

  it("falls back to the defaults when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    expect(readSavedLayout("k")).toEqual({});
    expect(() => writeSavedLayout("k", { left: { size: 280, collapsed: false } })).not.toThrow();
  });
});
