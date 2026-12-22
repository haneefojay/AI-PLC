"use client";

import type { SpecVersion } from "@aiplc/ts-contracts";
import { ArchiveIcon, FileTextIcon, LoaderCircleIcon, LockIcon, OctagonXIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { StatusBadge, type StatusTone } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/time";

import { SpecEditor, specSectionId } from "./spec-editor";
import { count, specCounts } from "./spec-model";
import type { SpecSnapshot, SpecSync, SpecSyncState } from "./spec-sync";

export type CentreView = "spec" | "program";

/** Spec | Program, over the centre (design spec §14.3). */
export function CentreSwitch({
  view,
  onChange,
  children,
}: {
  view: CentreView;
  onChange: (view: CentreView) => void;
  /** Controls of the shown view, at the right. */
  children?: ReactNode;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-panel px-2">
      <div role="group" aria-label="Centre view" className="flex h-full items-center gap-1">
        {(
          [
            ["spec", "Spec", "Alt+Shift+3"],
            ["program", "Program", "Alt+Shift+1"],
          ] as const
        ).map(([value, label, keys]) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            aria-keyshortcuts={keys}
            onClick={() => onChange(value)}
            className="relative h-full px-2 text-label-md text-fg-muted after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-fg after:opacity-0 hover:text-fg focus-visible:-outline-offset-2 aria-pressed:text-fg aria-pressed:after:opacity-100"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-2">{children}</div>
    </div>
  );
}

function syncWords(
  sync: SpecSyncState,
  problems: number,
): { tone: StatusTone; label: string; busy?: boolean } {
  switch (sync.kind) {
    case "saved":
      return { tone: "neutral", label: "Draft saved" };
    case "saving":
      return { tone: "neutral", label: "Saving draft…", busy: true };
    case "blocked":
      return { tone: "danger", label: `Not saved · ${count(problems, "problem")}` };
    case "offline":
      return { tone: "warning", label: "Offline · not saved yet" };
    case "conflict":
      return { tone: "danger", label: "Draft changed elsewhere" };
    case "refused":
      return { tone: "danger", label: "Not saved" };
  }
}

export interface SpecViewProps {
  snapshot: SpecSnapshot;
  sync: SpecSync;
  archived: boolean;
  /** The version shown read-only, or null for the draft. */
  versionId: string | null;
  onVersionChange: (id: string | null) => void;
  plantName: (id: string) => string;
  onDescribe: () => void;
  onWriteProgram: () => void;
}

/** What sits at the right of `CentreSwitch` in the Spec view: version, problems, sync state. */
export function SpecToolbar({
  snapshot,
  archived,
  versionId,
  onVersionChange,
}: Pick<SpecViewProps, "snapshot" | "archived" | "versionId" | "onVersionChange">) {
  const versions = snapshot.server?.versions ?? [];
  if (!snapshot.draft) return null;
  const words = syncWords(
    snapshot.sync,
    snapshot.problems.filter((p) => p.blocks === "save").length,
  );
  return (
    <>
      {versionId || archived ? (
        <span className="flex items-center gap-1 text-body-sm text-fg-muted">
          <LockIcon aria-hidden="true" className="size-3" />
          Read-only
        </span>
      ) : (
        <>
          {snapshot.problems.length && snapshot.sync.kind !== "blocked" ? (
            <StatusBadge tone="danger" label={count(snapshot.problems.length, "problem")} />
          ) : null}
          <span role="status">
            <StatusBadge {...words} />
          </span>
        </>
      )}
      {versions.length ? (
        <Select
          value={versionId ?? "draft"}
          onValueChange={(id) => onVersionChange(id === "draft" ? null : id)}
        >
          <SelectTrigger size="sm" aria-label="Spec version" className="h-6">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="draft">Draft</SelectItem>
            {versions
              .map((v, i) => (
                <SelectItem key={v.id} value={v.id}>
                  v{i + 1}
                </SelectItem>
              ))
              .reverse()}
          </SelectContent>
        </Select>
      ) : null}
    </>
  );
}

/** The centre's Spec view (design spec §14.3): the draft, or a confirmed version read-only. */
export function SpecView(props: SpecViewProps) {
  const { snapshot, sync, archived, versionId, plantName } = props;
  const versions = snapshot.server?.versions ?? [];
  const at = versions.findIndex((v) => v.id === versionId);
  const version = at >= 0 ? versions[at]! : null;

  if (snapshot.status === "loading") {
    return (
      <div className="flex flex-col gap-3 p-3" aria-busy="true" aria-label="Loading the spec">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }
  if (snapshot.status === "error") {
    return (
      <div className="p-4">
        <ErrorState
          title="Could not load the spec"
          error={snapshot.error}
          onRetry={() => void sync.load()}
        />
      </div>
    );
  }
  if (version) {
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        <VersionBanner
          version={version}
          number={at + 1}
          onEdit={archived ? undefined : () => props.onVersionChange(null)}
        />
        <SpecEditor
          key={version.id}
          spec={version.spec}
          readOnly
          plantName={version.plant_id ? plantName(version.plant_id) : null}
          problems={[]}
          onEdit={() => {}}
        />
      </div>
    );
  }
  if (!snapshot.draft) {
    const asked = !!snapshot.server?.messages.length;
    return (
      <EmptyState
        icon={FileTextIcon}
        title="No spec yet"
        description={
          archived
            ? "Nothing was described before this project was archived."
            : asked
              ? "Answer the agent's question to get a spec. Its inputs, outputs, sequence and checks appear here for you to correct and confirm."
              : "Describe your process to the agent. Its inputs, outputs, sequence and checks appear here for you to correct and confirm."
        }
        action={
          archived ? undefined : (
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={props.onDescribe}>
                {asked ? "Answer the agent" : "Describe your process"}
              </Button>
              <Button variant="outline" onClick={props.onWriteProgram}>
                Write the program yourself
              </Button>
            </div>
          )
        }
      />
    );
  }
  const whole = snapshot.problems.filter((p) => p.path === "");
  const plantId = snapshot.plantId ?? null;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      {archived ? (
        <Note icon={<ArchiveIcon aria-hidden="true" />}>Archived projects are read-only.</Note>
      ) : snapshot.pending ? (
        <Note icon={<LoaderCircleIcon aria-hidden="true" className="animate-spin" />}>
          The agent is preparing a reply. You can edit again when it is here.
        </Note>
      ) : null}
      {whole.map((p, i) => (
        <p
          key={i}
          role="alert"
          className="flex items-start gap-1.5 border-b border-danger-border bg-danger-surface px-3 py-1.5 text-body-md text-danger-text"
        >
          <OctagonXIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {p.message}
        </p>
      ))}
      <SpecEditor
        spec={snapshot.draft}
        readOnly={archived || !!snapshot.pending || snapshot.confirming}
        plantName={plantId ? plantName(plantId) : null}
        problems={snapshot.problems}
        onEdit={(change) => sync.edit(change)}
      />
    </div>
  );
}

function Note({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex min-h-8 items-center gap-2 border-b border-border bg-sunken px-3 py-1.5 text-body-sm [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icon}
      <span>{children}</span>
    </p>
  );
}

function VersionBanner({
  version,
  number,
  onEdit,
}: {
  version: SpecVersion;
  number: number;
  onEdit?: () => void;
}) {
  return (
    <Note icon={<LockIcon aria-hidden="true" />}>
      v{number}, confirmed {formatDateTime(version.created_at)}. Confirmed versions never change.{" "}
      {onEdit ? (
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onEdit}>
          Edit the draft
        </Button>
      ) : null}
    </Note>
  );
}

/** Someone else, or the agent, changed the draft: nothing is overwritten without this choice. */
export function SpecConflictDialog({ snapshot, sync }: { snapshot: SpecSnapshot; sync: SpecSync }) {
  const conflict = snapshot.sync.kind === "conflict" ? snapshot.sync : null;
  const theirsRef = useRef<HTMLButtonElement>(null);
  const theirs = conflict?.theirs.draft;
  const describe = (spec: typeof theirs) => {
    if (!spec) return "no draft";
    const c = specCounts(spec);
    return `${count(c.inputs, "input")}, ${count(c.outputs, "output")}, ${count(c.steps, "step")}, ${count(c.checks, "check")}`;
  };
  return (
    // No way out without a choice: editing stays paused, and both drafts are kept, until then.
    <Dialog open={conflict !== null}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          theirsRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>The spec changed elsewhere</DialogTitle>
          <DialogDescription>
            Another tab, a teammate or the agent saved a newer draft while you were editing. Choose
            which one to keep.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-md">
          <dt className="text-fg-muted">Newer draft</dt>
          <dd>{describe(theirs)}</dd>
          <dt className="text-fg-muted">Yours</dt>
          <dd>{describe(snapshot.draft)}</dd>
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={() => sync.resolveConflict("mine")}>
            Replace it with mine
          </Button>
          <Button ref={theirsRef} variant="outline" onClick={() => sync.resolveConflict("theirs")}>
            Use the newer draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Move to a group of the spec: scroll to its heading and put focus there. */
export function focusSpecSection(name: string): void {
  const heading = document.getElementById(specSectionId(name));
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

/** Runs `focus` once after the Spec view was shown for it. */
export function useFocusOnShow(name: string | null, shown: boolean, done: () => void): void {
  useEffect(() => {
    if (!name || !shown) return;
    focusSpecSection(name);
    done();
  }, [name, shown, done]);
}
