import { ActivityIcon, FileCode2Icon, FolderOpenIcon } from "lucide-react";

import { EmptyState } from "@/components/domain/empty-state";
import { AppShell } from "@/components/shell/app-shell";
import { WorkspaceLayout, WorkspacePane } from "@/components/shell/workspace-layout";
import { ApiPanel } from "@/components/workspace/api-panel";

// The workspace with nothing open yet. Projects (F3), the editor (F1) and plant views (F2) fill
// these panes in later phases; their empty states say what each pane will hold.
export default function WorkspacePage() {
  return (
    <AppShell>
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-border bg-canvas px-3">
        <h1 className="text-headline-md text-fg">Workspace</h1>
        <p className="text-body-sm text-fg-muted">No project open</p>
      </div>
      <WorkspaceLayout
        left={
          <WorkspacePane title="Project">
            <EmptyState
              icon={FolderOpenIcon}
              title="No project open"
              description="A project holds the process description, its confirmed I/O list and every program version."
            />
          </WorkspacePane>
        }
        centre={
          <WorkspacePane title="Program">
            <EmptyState
              icon={FileCode2Icon}
              title="No program yet"
              description="Structured Text and the ladder view open here, always with their verification status."
            />
          </WorkspacePane>
        }
        right={
          <WorkspacePane title="Plant and trace">
            <EmptyState
              icon={ActivityIcon}
              title="No plant selected"
              description="The plant diagram and signal trace play here while a program is verified."
            />
          </WorkspacePane>
        }
        bottom={
          <WorkspacePane title="Run log">
            <ApiPanel />
          </WorkspacePane>
        }
      />
    </AppShell>
  );
}
