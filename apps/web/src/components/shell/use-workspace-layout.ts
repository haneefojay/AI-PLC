"use client";

/**
 * Sizes, collapse and saved state of the workspace panes (design spec §4 and §7). Pixel sizes
 * come from the spec; the layout that renders them is `workspace-layout.tsx`.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  usePanelRef,
  type LayoutChangedMeta,
  type PanelImperativeHandle,
  type PanelSize,
} from "react-resizable-panels";

export type WorkspacePaneId = "left" | "right" | "bottom";

export const WORKSPACE_PANES: readonly WorkspacePaneId[] = ["left", "right", "bottom"];

interface PaneSizes {
  /** Width (side panes) or height (dock) at 1440 px, in pixels. */
  size: number;
  /** The same at a viewport of 1360 px or less (checked at 1280). */
  compactSize: number;
  min: number;
  /** Pixels for the side panes; the dock's maximum is a share of the centre column. */
  max: number | string;
  /** Size when collapsed: 0 for the side panes, the 33 px header bar for the dock. */
  collapsed: number;
}

/** Design spec §4. The dock's open minimum is not in the spec: 120 px keeps a few rows visible. */
export const WORKSPACE_PANE_SIZES: Record<WorkspacePaneId, PaneSizes> = {
  left: { size: 264, compactSize: 232, min: 200, max: 360, collapsed: 0 },
  right: { size: 384, compactSize: 344, min: 320, max: 520, collapsed: 0 },
  bottom: { size: 236, compactSize: 236, min: 120, max: "60%", collapsed: 33 },
};

/** The centre column (editor and dock) never gets narrower than this (design spec §4). */
export const WORKSPACE_CENTRE_MIN = 480;

/** Below this viewport width the workspace shows its narrow view instead (design spec §4, §13.9). */
export const WORKSPACE_MIN_WIDTH = 1024;
export const WORKSPACE_WIDE_ENOUGH_QUERY = `(min-width: ${WORKSPACE_MIN_WIDTH}px)`;

/** Where the spec's "≤ 1360" column of pane sizes starts. */
export const WORKSPACE_COMPACT_QUERY = "(max-width: 1360px)";

/** Below this viewport width the right pane starts collapsed when nothing was saved. */
export const WORKSPACE_RIGHT_OPEN_QUERY = "(min-width: 1280px)";

/** localStorage key for the saved pane sizes and collapsed state (a UI preference). */
export const WORKSPACE_LAYOUT_STORAGE_KEY = "zoralogic-workspace-layout";

/** The keyboard shortcuts, matched by key code so every keyboard layout works (design spec §7). */
export const WORKSPACE_PANE_SHORTCUTS: Record<WorkspacePaneId, { code: string; label: string }> = {
  left: { code: "Digit1", label: "Ctrl Shift 1" },
  bottom: { code: "Digit2", label: "Ctrl Shift 2" },
  right: { code: "Digit3", label: "Ctrl Shift 3" },
};

/**
 * The pane a key press toggles, or null. Ctrl Shift and a digit on every platform: on macOS
 * `⌘ Shift 3` and `4` are the system's screenshot keys, so Ctrl is used there too.
 */
export function paneForShortcut(event: {
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): WorkspacePaneId | null {
  if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return null;
  for (const pane of WORKSPACE_PANES) {
    if (WORKSPACE_PANE_SHORTCUTS[pane].code === event.code) return pane;
  }
  return null;
}

export interface PaneState {
  /** The open size in pixels, kept while collapsed so expanding restores it. */
  size: number;
  collapsed: boolean;
}

export type SavedWorkspaceLayout = Partial<Record<WorkspacePaneId, PaneState>>;

const SAVED_VERSION = 1;

/** The open size limits in pixels for a pane, given the centre column's height for the dock. */
function clampSize(pane: WorkspacePaneId, size: number): number {
  const { min, max } = WORKSPACE_PANE_SIZES[pane];
  const upper = typeof max === "number" ? max : Number.POSITIVE_INFINITY;
  return Math.round(Math.min(Math.max(size, min), upper));
}

function parsePane(pane: WorkspacePaneId, value: unknown): PaneState | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { size, collapsed } = value as { size?: unknown; collapsed?: unknown };
  if (typeof size !== "number" || !Number.isFinite(size) || typeof collapsed !== "boolean") {
    return undefined;
  }
  return { size: clampSize(pane, size), collapsed };
}

/** Reads a saved layout; anything unreadable or from another version counts as nothing saved. */
export function parseSavedLayout(raw: string | null): SavedWorkspaceLayout {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof data !== "object" || data === null) return {};
  const record = data as Record<string, unknown>;
  if (record.version !== SAVED_VERSION) return {};
  const saved: SavedWorkspaceLayout = {};
  for (const pane of WORKSPACE_PANES) {
    const state = parsePane(pane, record[pane]);
    if (state) saved[pane] = state;
  }
  return saved;
}

export function serializeLayout(layout: SavedWorkspaceLayout): string {
  const record: Record<string, unknown> = { version: SAVED_VERSION };
  for (const pane of WORKSPACE_PANES) {
    const state = layout[pane];
    if (state) record[pane] = { size: clampSize(pane, state.size), collapsed: state.collapsed };
  }
  return JSON.stringify(record);
}

/** Storage can be blocked (privacy settings): reads then fall back to the defaults. */
export function readSavedLayout(key: string): SavedWorkspaceLayout {
  try {
    return parseSavedLayout(localStorage.getItem(key));
  } catch {
    return {};
  }
}

export function writeSavedLayout(key: string, layout: SavedWorkspaceLayout): void {
  try {
    localStorage.setItem(key, serializeLayout(layout));
  } catch {
    // Storage blocked or full: the layout lasts until the page is reloaded.
  }
}

/**
 * The layout a workspace opens with: what was saved, else the spec's sizes for this viewport.
 * With nothing saved for it, the right pane starts collapsed below 1280 px, where the three
 * panes' minimums do not fit beside the navigation rail.
 */
export function initialLayout(
  saved: SavedWorkspaceLayout,
  viewport: { compact: boolean; rightOpen: boolean },
): Record<WorkspacePaneId, PaneState> {
  const pick = (pane: WorkspacePaneId, collapsedByDefault: boolean): PaneState => {
    const sizes = WORKSPACE_PANE_SIZES[pane];
    return (
      saved[pane] ?? {
        size: viewport.compact ? sizes.compactSize : sizes.size,
        collapsed: collapsedByDefault,
      }
    );
  };
  return {
    left: pick("left", false),
    right: pick("right", !viewport.rightOpen),
    bottom: pick("bottom", false),
  };
}

/**
 * The narrowest group that holds both side panes and the centre at their minimums, with the
 * two 1 px separators. Collapsed panes take no width.
 */
export function minimumGroupWidth(collapsed: { left: boolean; right: boolean }): number {
  const separators = 2;
  return (
    (collapsed.left ? 0 : WORKSPACE_PANE_SIZES.left.min) +
    WORKSPACE_CENTRE_MIN +
    (collapsed.right ? 0 : WORKSPACE_PANE_SIZES.right.min) +
    separators
  );
}

function matches(query: string): boolean {
  return typeof matchMedia === "function" && matchMedia(query).matches;
}

/** Keys pressed inside a dialog belong to the dialog, not to the workspace behind it. */
function inDialog(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"]') !== null
  );
}

export interface WorkspaceLayoutState {
  /** The layout the panes mount with: a collapsed pane mounts at its collapsed size. */
  initial: Record<WorkspacePaneId, PaneState>;
  collapsed: Record<WorkspacePaneId, boolean>;
  panelRefs: Record<WorkspacePaneId, RefObject<PanelImperativeHandle | null>>;
  /** Each pane's outer element, so focus can leave a pane that collapses. */
  paneElements: RefObject<Record<WorkspacePaneId, HTMLElement | null>>;
  /** The centre column, where focus goes when the pane holding it collapses. */
  centreElement: RefObject<HTMLDivElement | null>;
  /** The horizontal group, measured to keep the panes' minimums on screen. */
  groupElement: RefObject<HTMLDivElement | null>;
  onPaneResize: (pane: WorkspacePaneId) => (size: PanelSize) => void;
  onLayoutChanged: (layout: unknown, meta: LayoutChangedMeta) => void;
  toggle: (pane: WorkspacePaneId) => void;
  collapse: (pane: WorkspacePaneId) => void;
  expand: (pane: WorkspacePaneId) => void;
}

/**
 * State behind `WorkspaceLayout`: opens with the saved layout, collapses and expands panes, saves
 * what the user changes, and keeps the panes' minimums on screen.
 *
 * Saving: a resize with the pointer or the keyboard, a pane button and a shortcut are saved. A
 * pane collapsed automatically (the right pane below 1280 px with nothing saved, or a pane folded
 * because the window is too narrow for both) is not: its saved state stays as it was, so a narrow
 * laptop window does not change the layout of a wide monitor.
 */
export function useWorkspaceLayoutState({
  storageKey,
  active,
}: {
  /** null: nothing is read or saved. */
  storageKey: string | null;
  /** The layout is on screen: shortcuts and the width check run only then. */
  active: boolean;
}): WorkspaceLayoutState {
  const [opening] = useState(() => {
    const saved = storageKey ? readSavedLayout(storageKey) : {};
    const layout = initialLayout(saved, {
      compact: matches(WORKSPACE_COMPACT_QUERY),
      rightOpen: matches(WORKSPACE_RIGHT_OPEN_QUERY),
    });
    return { saved, layout };
  });
  const initial = opening.layout;

  const leftRef = usePanelRef();
  const rightRef = usePanelRef();
  const bottomRef = usePanelRef();
  const panelRefs = useMemo(
    () => ({ left: leftRef, right: rightRef, bottom: bottomRef }),
    [leftRef, rightRef, bottomRef],
  );

  const [collapsed, setCollapsed] = useState<Record<WorkspacePaneId, boolean>>(() => ({
    left: initial.left.collapsed,
    right: initial.right.collapsed,
    bottom: initial.bottom.collapsed,
  }));

  const saved = useRef<SavedWorkspaceLayout>(opening.saved);
  const openSizes = useRef<Record<WorkspacePaneId, number>>({
    left: initial.left.size,
    right: initial.right.size,
    bottom: initial.bottom.size,
  });
  /** Collapsed by the layout, not by the user: kept out of the saved state. */
  const auto = useRef<Record<WorkspacePaneId, boolean>>({
    left: false,
    right: initial.right.collapsed && opening.saved.right === undefined,
    bottom: false,
  });
  const paneElements = useRef<Record<WorkspacePaneId, HTMLElement | null>>({
    left: null,
    right: null,
    bottom: null,
  });
  const centreElement = useRef<HTMLDivElement | null>(null);
  const groupElement = useRef<HTMLDivElement | null>(null);

  const isCollapsed = useCallback(
    (pane: WorkspacePaneId) => panelRefs[pane].current?.isCollapsed() ?? collapsed[pane],
    [panelRefs, collapsed],
  );

  const groupWidth = useCallback(
    () => groupElement.current?.getBoundingClientRect().width ?? 0,
    [],
  );

  /** Mirrors the panels' collapsed state, which the library owns, into React state. */
  const syncCollapsed = useCallback(() => {
    setCollapsed((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const pane of WORKSPACE_PANES) {
        const paneCollapsed = panelRefs[pane].current?.isCollapsed();
        if (paneCollapsed !== undefined && paneCollapsed !== previous[pane]) {
          next[pane] = paneCollapsed;
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [panelRefs]);

  const persist = useCallback(() => {
    // Nothing to measure while the layout is hidden (the window went below 1024 px).
    if (!storageKey || groupWidth() === 0) return;
    const next: SavedWorkspaceLayout = { ...saved.current };
    for (const pane of WORKSPACE_PANES) {
      const handle = panelRefs[pane].current;
      if (!handle) continue;
      const paneCollapsed = handle.isCollapsed();
      if (!paneCollapsed) {
        auto.current[pane] = false;
        openSizes.current[pane] = handle.getSize().inPixels;
      }
      if (auto.current[pane]) continue;
      next[pane] = { size: openSizes.current[pane], collapsed: paneCollapsed };
    }
    saved.current = next;
    writeSavedLayout(storageKey, next);
  }, [storageKey, panelRefs, groupWidth]);

  const persistSoon = useCallback(() => {
    requestAnimationFrame(persist);
  }, [persist]);

  /** Focus inside a pane that collapses moves to the centre column (the dock's bar stays). */
  const releaseFocus = useCallback((pane: WorkspacePaneId) => {
    const element = paneElements.current[pane];
    const focused = document.activeElement;
    if (!element || !(focused instanceof Element) || !element.contains(focused)) return;
    if (pane === "bottom" && focused.closest("[data-workspace-pane-header]")) return;
    centreElement.current?.focus({ preventScroll: true });
  }, []);

  const collapseBy = useCallback(
    (pane: WorkspacePaneId, by: "user" | "layout") => {
      const handle = panelRefs[pane].current;
      if (!handle || handle.isCollapsed()) return;
      releaseFocus(pane);
      handle.collapse();
      auto.current[pane] = by === "layout";
      syncCollapsed();
    },
    [panelRefs, releaseFocus, syncCollapsed],
  );

  const collapse = useCallback(
    (pane: WorkspacePaneId) => {
      collapseBy(pane, "user");
      persistSoon();
    },
    [collapseBy, persistSoon],
  );

  const expand = useCallback(
    (pane: WorkspacePaneId) => {
      const handle = panelRefs[pane].current;
      if (!handle || !handle.isCollapsed()) return;
      if (pane !== "bottom") {
        // Opening one side pane in a window too narrow for both folds the other one.
        const other: WorkspacePaneId = pane === "left" ? "right" : "left";
        const width = groupWidth();
        const needed = minimumGroupWidth({
          left: pane === "left" ? false : isCollapsed("left"),
          right: pane === "right" ? false : isCollapsed("right"),
        });
        if (width > 0 && width < needed) collapseBy(other, "layout");
      }
      handle.expand();
      // A pane that mounted collapsed has no open size of its own yet: restore the saved one.
      handle.resize(Math.round(openSizes.current[pane]));
      auto.current[pane] = false;
      syncCollapsed();
      persistSoon();
    },
    [panelRefs, isCollapsed, collapseBy, persistSoon, groupWidth, syncCollapsed],
  );

  const toggle = useCallback(
    (pane: WorkspacePaneId) => {
      if (isCollapsed(pane)) expand(pane);
      else collapse(pane);
    },
    [isCollapsed, expand, collapse],
  );

  const onPaneResize = useCallback(
    (pane: WorkspacePaneId) => (size: PanelSize) => {
      // A hidden layout (the window went below 1024 px) measures 0: no size to remember.
      if (groupWidth() > 0 && !panelRefs[pane].current?.isCollapsed()) {
        openSizes.current[pane] = size.inPixels;
      }
      syncCollapsed();
    },
    [groupWidth, panelRefs, syncCollapsed],
  );

  const onLayoutChanged = useCallback(
    (_layout: unknown, meta: LayoutChangedMeta) => {
      if (meta.isUserInteraction) persist();
    },
    [persist],
  );

  // Keep the minimums on screen: when the window gets too narrow for both side panes, the right
  // pane folds first, then the left (layout collapses, not saved).
  useEffect(() => {
    const element = groupElement.current;
    if (!active || !element || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const width = element.getBoundingClientRect().width;
      if (width === 0) return;
      for (const pane of ["right", "left"] as const) {
        const fits =
          width >=
          minimumGroupWidth({
            left: panelRefs.left.current?.isCollapsed() ?? false,
            right: panelRefs.right.current?.isCollapsed() ?? false,
          });
        if (fits) return;
        collapseBy(pane, "layout");
      }
    };
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, panelRefs, collapseBy]);

  // Ctrl Shift 1, 2 and 3 toggle the left pane, the dock and the right pane (design spec §7).
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || inDialog(event.target)) return;
      const pane = paneForShortcut(event);
      if (!pane) return;
      event.preventDefault();
      toggle(pane);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, toggle]);

  return {
    initial,
    collapsed,
    panelRefs,
    paneElements,
    centreElement,
    groupElement,
    onPaneResize,
    onLayoutChanged,
    toggle,
    collapse,
    expand,
  };
}
