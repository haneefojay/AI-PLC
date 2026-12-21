"use client";

import {
  PanelBottomCloseIcon,
  PanelBottomOpenIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/lib/use-media-query";
import { useHydrated } from "@/lib/use-platform";
import { cn } from "@/lib/utils";

import {
  WORKSPACE_CENTRE_MIN,
  WORKSPACE_LAYOUT_STORAGE_KEY,
  WORKSPACE_PANE_SHORTCUTS,
  WORKSPACE_PANE_SIZES,
  WORKSPACE_WIDE_ENOUGH_QUERY,
  useWorkspaceLayoutState,
  type WorkspacePaneId,
} from "./use-workspace-layout";

export type { WorkspacePaneId } from "./use-workspace-layout";

export interface WorkspacePanels {
  collapsed: Record<WorkspacePaneId, boolean>;
  toggle: (pane: WorkspacePaneId) => void;
  collapse: (pane: WorkspacePaneId) => void;
  expand: (pane: WorkspacePaneId) => void;
  /** The panes' names, for buttons placed elsewhere (e.g. a "Runs" button in the run bar). */
  labels: Record<WorkspacePaneId, string>;
  /** The element id of each pane, for `aria-controls`. */
  ids: Record<WorkspacePaneId, string>;
}

const WorkspacePanelsContext = createContext<WorkspacePanels | null>(null);

/**
 * Collapse state and actions of the enclosing `WorkspaceLayout`, for buttons that open or close a
 * pane from outside its header. Null outside a workspace.
 */
export function useWorkspacePanels(): WorkspacePanels | null {
  return useContext(WorkspacePanelsContext);
}

const PANE_ICONS: Record<WorkspacePaneId, { open: LucideIcon; close: LucideIcon }> = {
  left: { open: PanelLeftOpenIcon, close: PanelLeftCloseIcon },
  right: { open: PanelRightOpenIcon, close: PanelRightCloseIcon },
  bottom: { open: PanelBottomOpenIcon, close: PanelBottomCloseIcon },
};

/** "Collapse the Runs pane" or "Expand the Runs pane": the button's name and tooltip. */
export function paneToggleLabel(label: string, collapsed: boolean): string {
  return `${collapsed ? "Expand" : "Collapse"} the ${label} pane`;
}

/** The button that collapses or expands a pane, with its shortcut in the tooltip. */
export function WorkspacePaneToggle({ pane }: { pane: WorkspacePaneId }) {
  const panels = useWorkspacePanels();
  if (!panels) return null;
  const collapsed = panels.collapsed[pane];
  const Icon = collapsed ? PANE_ICONS[pane].open : PANE_ICONS[pane].close;
  const label = paneToggleLabel(panels.labels[pane], collapsed);
  const shortcut = WORKSPACE_PANE_SHORTCUTS[pane].label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-expanded={!collapsed}
          aria-controls={panels.ids[pane]}
          aria-keyshortcuts={shortcut.replaceAll(" ", "+")}
          onClick={() => panels.toggle(pane)}
        >
          <Icon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} · {shortcut}
      </TooltipContent>
    </Tooltip>
  );
}

export interface WorkspacePaneProps {
  /** Pane heading, also its accessible name. */
  title: string;
  /** Controls at the right of the pane header (view switch, actions). */
  actions?: ReactNode;
  /**
   * The workspace pane this is: adds the collapse button to the header. In the dock the header
   * stays visible as the 33 px bar while collapsed, and the content leaves the tab order.
   */
  pane?: WorkspacePaneId;
  children: ReactNode;
  className?: string;
}

/** A titled pane: a 32 px header strip over scrollable content. */
export function WorkspacePane({ title, actions, pane, children, className }: WorkspacePaneProps) {
  const id = `pane-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const panels = useWorkspacePanels();
  const collapsed = pane ? (panels?.collapsed[pane] ?? false) : false;
  return (
    <section
      aria-labelledby={id}
      className={cn("flex h-full min-h-0 flex-col bg-panel", className)}
    >
      <div
        data-workspace-pane-header=""
        className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3"
      >
        <h2 id={id} className="text-title-sm text-fg">
          {title}
        </h2>
        {actions || pane ? (
          <div className="ml-auto flex items-center gap-1">
            {actions}
            {pane ? <WorkspacePaneToggle pane={pane} /> : null}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto" inert={collapsed}>
        {children}
      </div>
    </section>
  );
}

/** Shown below 1024 px when the screen passes no `narrow` view of its own (design spec §13.9). */
export function WorkspaceNarrowNotice() {
  return (
    <EmptyState
      title="This window is too narrow for the workspace"
      description="Open on a larger screen to see traces and edit the program."
    />
  );
}

const DEFAULT_LABELS: Record<WorkspacePaneId, string> = {
  left: "Program",
  right: "Runs",
  bottom: "Evidence",
};

export interface WorkspaceLayoutProps {
  /** Program and plant I/O (F4); the spec tree from F5. */
  left: ReactNode;
  /** Structured Text editor, report or ladder view. */
  centre: ReactNode;
  /** Runs (F4); the agent from F5. */
  right: ReactNode;
  /** The evidence dock under the editor. A `WorkspacePane` with `pane="bottom"` keeps its bar. */
  bottom: ReactNode;
  /** What a window narrower than 1024 px shows instead: a read-only view. */
  narrow?: ReactNode;
  /** Pane names for the collapse buttons, separators and `useWorkspacePanels`. */
  labels?: Partial<Record<WorkspacePaneId, string>>;
  /** Where the pane sizes are saved in this browser; null saves nothing. */
  storageKey?: string | null;
}

/**
 * The workspace (design spec §3, §4, §13.1): program left, editor centre with the evidence dock
 * under it, runs right. Pane sizes follow §4 in pixels: the side panes keep their width as the
 * window grows and the centre takes the rest. Every pane collapses (its header button,
 * `Ctrl Shift 1/2/3`, or dragging its separator past the minimum), and sizes and collapsed state
 * are saved in this browser. Separators resize with the pointer or the arrow keys. Below 1024 px
 * the `narrow` view is shown instead.
 */
export function WorkspaceLayout({
  left,
  centre,
  right,
  bottom,
  narrow,
  labels,
  storageKey = WORKSPACE_LAYOUT_STORAGE_KEY,
}: WorkspaceLayoutProps) {
  const hydrated = useHydrated();
  const wideEnough = useMediaQuery(WORKSPACE_WIDE_ENOUGH_QUERY);
  // Once shown, the layout stays mounted when the window narrows, so the editor keeps its state.
  const [shown, setShown] = useState(false);
  if (hydrated && wideEnough && !shown) setShown(true);

  // The saved sizes and the viewport are only known in the browser.
  if (!hydrated) return <div className="min-h-0 flex-1" />;

  return (
    <>
      {wideEnough ? null : (
        <div data-slot="workspace-narrow" className="min-h-0 flex-1 overflow-auto">
          {narrow ?? <WorkspaceNarrowNotice />}
        </div>
      )}
      {shown ? (
        <div
          data-slot="workspace-layout"
          className={cn("flex min-h-0 min-w-0 flex-1", !wideEnough && "hidden")}
        >
          <WorkspacePanes
            left={left}
            centre={centre}
            right={right}
            bottom={bottom}
            labels={{ ...DEFAULT_LABELS, ...labels }}
            storageKey={storageKey}
            active={wideEnough}
          />
        </div>
      ) : null}
    </>
  );
}

const PANE_IDS: Record<WorkspacePaneId, string> = {
  left: "workspace-left",
  right: "workspace-right",
  bottom: "workspace-bottom",
};

function WorkspacePanes({
  left,
  centre,
  right,
  bottom,
  labels,
  storageKey,
  active,
}: {
  left: ReactNode;
  centre: ReactNode;
  right: ReactNode;
  bottom: ReactNode;
  labels: Record<WorkspacePaneId, string>;
  storageKey: string | null;
  active: boolean;
}) {
  const {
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
  } = useWorkspaceLayoutState({ storageKey, active });
  const panels: WorkspacePanels = { collapsed, toggle, collapse, expand, labels, ids: PANE_IDS };
  const sizes = WORKSPACE_PANE_SIZES;
  const paneRef = (pane: WorkspacePaneId) => (element: HTMLDivElement | null) => {
    paneElements.current[pane] = element;
  };

  return (
    <WorkspacePanelsContext.Provider value={panels}>
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 flex-1"
        elementRef={groupElement}
        onLayoutChanged={onLayoutChanged}
      >
        <ResizablePanel
          id={PANE_IDS.left}
          panelRef={panelRefs.left}
          defaultSize={initial.left.collapsed ? sizes.left.collapsed : initial.left.size}
          minSize={sizes.left.min}
          maxSize={sizes.left.max}
          collapsible
          collapsedSize={sizes.left.collapsed}
          groupResizeBehavior="preserve-pixel-size"
          onResize={onPaneResize("left")}
        >
          <div ref={paneRef("left")} className="h-full min-h-0" inert={collapsed.left}>
            {left}
          </div>
        </ResizablePanel>
        <ResizableHandle aria-label={`Resize the ${labels.left} pane`} />
        <ResizablePanel id="workspace-centre" minSize={WORKSPACE_CENTRE_MIN}>
          <div ref={centreElement} tabIndex={-1} className="h-full min-h-0 outline-none">
            <ResizablePanelGroup orientation="vertical" onLayoutChanged={onLayoutChanged}>
              <ResizablePanel id="workspace-editor" minSize="40%">
                {centre}
              </ResizablePanel>
              <ResizableHandle aria-label={`Resize the ${labels.bottom} pane`} />
              <ResizablePanel
                id={PANE_IDS.bottom}
                panelRef={panelRefs.bottom}
                defaultSize={
                  initial.bottom.collapsed ? sizes.bottom.collapsed : initial.bottom.size
                }
                minSize={sizes.bottom.min}
                maxSize={sizes.bottom.max}
                collapsible
                collapsedSize={sizes.bottom.collapsed}
                groupResizeBehavior="preserve-pixel-size"
                onResize={onPaneResize("bottom")}
              >
                <div ref={paneRef("bottom")} className="h-full min-h-0">
                  {bottom}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </ResizablePanel>
        <ResizableHandle aria-label={`Resize the ${labels.right} pane`} />
        <ResizablePanel
          id={PANE_IDS.right}
          panelRef={panelRefs.right}
          defaultSize={initial.right.collapsed ? sizes.right.collapsed : initial.right.size}
          minSize={sizes.right.min}
          maxSize={sizes.right.max}
          collapsible
          collapsedSize={sizes.right.collapsed}
          groupResizeBehavior="preserve-pixel-size"
          onResize={onPaneResize("right")}
        >
          <div ref={paneRef("right")} className="h-full min-h-0" inert={collapsed.right}>
            {right}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </WorkspacePanelsContext.Provider>
  );
}
