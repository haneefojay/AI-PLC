"use client";

import { XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useMediaQuery } from "@/lib/use-media-query";

/** At or above this width the right pane sits beside the centre; below it, it is a sheet. */
export const WORKSPACE_WIDE = "(min-width: 1200px)";
const ROOMY = "(min-width: 1361px)";

export interface WorkspaceLayoutProps {
  /** Program, plant I/O and assertions (the spec tree from F5). */
  left: ReactNode;
  /** Editor (F6: or ladder). */
  centre: ReactNode;
  /** Evidence dock under the centre. */
  dock: ReactNode;
  /** Runs in F4; the Agent pane from F5. */
  right: ReactNode;
  /** Accessible name of the right pane's sheet, e.g. "Runs". */
  rightTitle: string;
  /** Tablet width: whether the right sheet is open. */
  rightOpen: boolean;
  onRightOpenChange: (open: boolean) => void;
  leftPanelRef?: React.Ref<PanelImperativeHandle | null>;
  dockPanelRef?: React.Ref<PanelImperativeHandle | null>;
}

/**
 * The workspace's fixed shape (design spec §3, §4; ai-plc-ui §5.1): left pane, the centre over the
 * evidence dock, right pane. Separators resize with the pointer or the arrow keys; the left pane
 * and the dock collapse. Below 1200 px the right pane becomes an overlay sheet.
 */
export function WorkspaceLayout({
  left,
  centre,
  dock,
  right,
  rightTitle,
  rightOpen,
  onRightOpenChange,
  leftPanelRef,
  dockPanelRef,
}: WorkspaceLayoutProps) {
  const wide = useMediaQuery(WORKSPACE_WIDE);
  const roomy = useMediaQuery(ROOMY);
  return (
    <div className="relative flex min-h-0 flex-1">
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel
          id="workspace-left"
          panelRef={leftPanelRef}
          defaultSize={roomy ? 264 : 232}
          minSize={200}
          maxSize={360}
          collapsible
          collapsedSize={0}
        >
          {left}
        </ResizablePanel>
        <ResizableHandle aria-label="Resize the program pane" />
        <ResizablePanel id="workspace-centre" minSize={480}>
          <ResizablePanelGroup orientation="vertical">
            <ResizablePanel id="workspace-editor" minSize="40%">
              {centre}
            </ResizablePanel>
            <ResizableHandle aria-label="Resize the evidence dock" />
            <ResizablePanel
              id="workspace-dock"
              panelRef={dockPanelRef}
              defaultSize={300}
              minSize={120}
              maxSize="60%"
              collapsible
              collapsedSize={33}
            >
              {dock}
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        {wide ? (
          <>
            <ResizableHandle aria-label={`Resize the ${rightTitle.toLowerCase()} pane`} />
            <ResizablePanel
              id="workspace-right"
              defaultSize={roomy ? 384 : 344}
              minSize={320}
              maxSize={520}
              collapsible
              collapsedSize={0}
            >
              {right}
            </ResizablePanel>
          </>
        ) : null}
      </ResizablePanelGroup>
      {!wide && rightOpen ? (
        <RightSheet title={rightTitle} onClose={() => onRightOpenChange(false)}>
          {right}
        </RightSheet>
      ) : null}
    </div>
  );
}

/** The right pane over the workspace at tablet width: Esc or the close button returns focus. */
function RightSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => opener?.focus?.();
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      className="absolute inset-y-0 right-0 z-30 flex w-[344px] flex-col border-l border-border-strong bg-panel outline-none"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Close ${title.toLowerCase()}`}
        className="absolute top-1 right-1 z-10"
        onClick={onClose}
      >
        <XIcon aria-hidden="true" />
      </Button>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

/** A titled pane: a 32 px header strip over scrollable content. */
export function WorkspacePane({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = `pane-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 id={id} className="text-title-sm text-fg">
          {title}
        </h2>
        {actions ? <div className="ml-auto flex items-center gap-1">{actions}</div> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}
