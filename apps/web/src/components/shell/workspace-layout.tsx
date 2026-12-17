"use client";

import type { ReactNode } from "react";

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { cn } from "@/lib/utils";

export interface WorkspacePaneProps {
  /** Pane heading, also its accessible name. */
  title: string;
  /** Controls at the right of the pane header (view switch, actions). */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A titled pane: a 32 px header strip over scrollable content. */
export function WorkspacePane({ title, actions, children, className }: WorkspacePaneProps) {
  const id = `pane-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn("flex h-full min-h-0 flex-col bg-panel", className)}
    >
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

export interface WorkspaceLayoutProps {
  /** Project and I/O spec. */
  left: ReactNode;
  /** Structured Text editor or ladder view. */
  centre: ReactNode;
  /** Plant view and trace. */
  right: ReactNode;
  /** Run log and console. */
  bottom: ReactNode;
}

/**
 * The workspace (ai-plc-ui §5.1): project and spec left, editor centre, plant and trace right,
 * run log at the bottom. Separators resize with the pointer or the arrow keys.
 */
export function WorkspaceLayout({ left, centre, right, bottom }: WorkspaceLayoutProps) {
  return (
    <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
      <ResizablePanel defaultSize="72%" minSize="30%">
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel defaultSize="22%" minSize="14%">
            {left}
          </ResizablePanel>
          <ResizableHandle aria-label="Resize project pane" />
          <ResizablePanel defaultSize="46%" minSize="25%">
            {centre}
          </ResizablePanel>
          <ResizableHandle aria-label="Resize plant pane" />
          <ResizablePanel defaultSize="32%" minSize="18%">
            {right}
          </ResizablePanel>
        </ResizablePanelGroup>
      </ResizablePanel>
      <ResizableHandle aria-label="Resize run log" />
      <ResizablePanel defaultSize="28%" minSize="10%">
        {bottom}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
