"use client";

import type { ProgramVersionSummary } from "@aiplc/ts-contracts";
import {
  DownloadIcon,
  EllipsisIcon,
  FileUpIcon,
  KeyboardIcon,
  LoaderCircleIcon,
  LockIcon,
  PlayIcon,
  SaveIcon,
  Undo2Icon,
} from "lucide-react";
import { useId, useState, type FormEvent, type RefObject } from "react";

import { DraftLabel } from "@/components/domain/draft-label";
import { StatusBadge, type StatusTone } from "@/components/domain/status-badge";
import type { SummaryLabel } from "@/components/playground/compile-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import type { DraftSyncState } from "./draft-sync";

export type EditorView = "edit" | "ladder" | "diff";

const VIEWS: readonly [EditorView, string, string][] = [
  ["edit", "ST", "Alt+Shift+1"],
  ["ladder", "Ladder", "Alt+Shift+4"],
  ["diff", "Changes", "Alt+Shift+2"],
];

/** ST, Ladder and Changes; Ladder only for a ladder program, Changes only where there is a draft. */
export function ViewSwitch({
  view,
  onChange,
  hasLadder,
  hasChanges = true,
}: {
  view: EditorView;
  onChange: (view: EditorView) => void;
  hasLadder: boolean;
  hasChanges?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="View"
      className="flex shrink-0 items-center rounded-sm border border-border bg-sunken p-0.5"
    >
      {VIEWS.filter(([value]) =>
        value === "ladder" ? hasLadder : value === "diff" ? hasChanges : true,
      ).map(([value, label, keys]) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          aria-keyshortcuts={keys}
          onClick={() => onChange(value)}
          className={cn(
            "h-6 rounded-sm border border-transparent px-2 text-label-md text-fg-muted hover:text-fg",
            view === value && "border-border bg-panel text-fg",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The sync state badge (design spec §13.4): tone and text, always both. */
export function syncBadge(
  sync: DraftSyncState,
  options: { sameAsVersion: number | null; online: boolean },
): { tone: StatusTone; label: string; busy?: boolean } {
  switch (sync.kind) {
    case "saved":
      if (options.sameAsVersion !== null)
        return { tone: "neutral", label: `Saved as v${options.sameAsVersion}` };
      return {
        tone: "neutral",
        label: sync.at ? `Draft saved ${formatTime(sync.at)}` : "Draft saved",
      };
    case "saving":
      return options.online
        ? { tone: "neutral", label: "Saving draft…", busy: true }
        : { tone: "warning", label: "Offline · kept in this browser" };
    case "local":
      return { tone: "warning", label: "Only in this browser" };
    case "offline":
      return { tone: "warning", label: "Offline · kept in this browser" };
    case "conflict":
      return { tone: "danger", label: "Draft changed elsewhere" };
    case "refused":
      return { tone: "danger", label: sync.message };
  }
}

export interface WorkspaceToolbarProps {
  fileName: string;
  /** The editor differs from the draft's base version. */
  edited: boolean;
  readOnly: boolean;
  view: EditorView;
  onViewChange: (view: EditorView) => void;
  /** The program is a ladder program, so it has a Ladder view (design spec §15.1). */
  hasLadder: boolean;
  /** Versions to compare against in Changes. */
  versions: readonly ProgramVersionSummary[];
  diffAgainst: string | null;
  onDiffAgainstChange: (programId: string) => void;
  sync: { tone: StatusTone; label: string; busy?: boolean };
  onSyncClick?: () => void;
  compileBadge: SummaryLabel | null;
  canSave: boolean;
  saving: boolean;
  onSaveVersion: (label: string | null) => void;
  canCompile: boolean;
  compiling: boolean;
  onCompile: () => void;
  autosave: boolean;
  onAutosaveChange: (on: boolean) => void;
  canDiscard: boolean;
  onDiscard: () => void;
  onOpenFile: () => void;
  /** The saved version the editor shows; null when its text is in no version. */
  exportVersion: number | null;
  onExport: () => void;
  /** The "More editor actions" button, where the export dialog returns the focus. */
  moreRef: RefObject<HTMLButtonElement | null>;
  onShowShortcuts: () => void;
}

/**
 * The workspace editor toolbar, 36 px (design spec §13.4). With both side panes open in a small
 * window the editor can be as narrow as 480 px: the toolbar then takes a second row.
 */
export function WorkspaceToolbar(props: WorkspaceToolbarProps) {
  const { view, onViewChange, readOnly } = props;
  return (
    <div
      role="toolbar"
      aria-label="Editor"
      className="@container/toolbar shrink-0 border-b border-border bg-panel"
    >
      <div
        className={cn(
          "flex min-h-9 items-center gap-2 px-2",
          view === "diff" || props.hasLadder
            ? "@max-[750px]/toolbar:flex-wrap @max-[750px]/toolbar:gap-y-1 @max-[750px]/toolbar:py-1"
            : "@max-[640px]/toolbar:flex-wrap @max-[640px]/toolbar:gap-y-1 @max-[640px]/toolbar:py-1",
        )}
      >
        <span
          title={props.fileName}
          className="max-w-60 min-w-12 shrink truncate @max-[640px]/toolbar:max-w-28 font-mono text-code-md text-fg"
        >
          {props.fileName}
        </span>
        {props.edited ? (
          <span className="shrink-0 text-body-sm text-fg-muted @max-[720px]/toolbar:hidden">
            edited
          </span>
        ) : null}
        {readOnly ? (
          <Badge variant="outline">
            <LockIcon aria-hidden="true" />
            Read-only
          </Badge>
        ) : null}
        <ViewSwitch view={view} onChange={onViewChange} hasLadder={props.hasLadder} />
        {view === "diff" && props.versions.length ? (
          <Select value={props.diffAgainst ?? ""} onValueChange={props.onDiffAgainstChange}>
            <SelectTrigger size="sm" aria-label="Compare against" className="h-6 shrink-0">
              <SelectValue placeholder="against…" />
            </SelectTrigger>
            <SelectContent>
              {props.versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  against v{v.version}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <DraftLabel className="shrink-0" />
        {/* When the editor is narrow the buttons lose their words first, then the compile badge
          drops out whole (the status bar shows the same state), then the file name is cut. The
          draft label, the sync state and the menu always stay (design spec §13.4). */}
        <span className="max-w-72 min-w-24 shrink truncate" title={props.sync.label}>
          {props.onSyncClick ? (
            <button type="button" onClick={props.onSyncClick} className="rounded-sm">
              <StatusBadge tone={props.sync.tone} label={props.sync.label} busy={props.sync.busy} />
            </button>
          ) : (
            <span role="status">
              <StatusBadge tone={props.sync.tone} label={props.sync.label} busy={props.sync.busy} />
            </span>
          )}
        </span>
        <div className="flex h-6 min-w-0 flex-1 flex-wrap items-center overflow-hidden">
          {/* A zero-width first item: a badge that does not fit wraps to the hidden second line. */}
          <span aria-hidden="true" className="h-6 w-px" />
          {props.compileBadge ? (
            <StatusBadge
              tone={props.compileBadge.tone}
              label={props.compileBadge.label}
              busy={props.compileBadge.busy}
              className="shrink-0"
            />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {readOnly ? null : (
            <>
              <SaveVersion {...props} />
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={props.canCompile ? -1 : 0} className="inline-flex rounded-sm">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={props.onCompile}
                      disabled={!props.canCompile}
                      aria-keyshortcuts="Control+B F7"
                    >
                      {props.compiling ? (
                        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                      ) : (
                        <PlayIcon aria-hidden="true" />
                      )}
                      <span className="@max-[880px]/toolbar:sr-only">
                        {props.compiling ? "Compiling" : "Compile"}
                      </span>
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Check that it compiles (Ctrl B or F7)</TooltipContent>
              </Tooltip>
            </>
          )}
          <MoreMenu {...props} />
        </div>
      </div>
    </div>
  );
}

function SaveVersion({ canSave, saving, onSaveVersion }: WorkspaceToolbarProps) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSaveVersion(label.trim() || null);
    setOpen(false);
    setLabel("");
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          disabled={!canSave || saving}
          aria-keyshortcuts="Control+S"
          title="Save the editor as a version (Ctrl S)"
        >
          {saving ? (
            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          ) : (
            <SaveIcon aria-hidden="true" />
          )}
          <span className="@max-[880px]/toolbar:sr-only">Save version</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor={id} className="text-label-md">
            Label <span className="font-normal text-fg-muted">(optional)</span>
          </label>
          <Input
            id={id}
            value={label}
            maxLength={120}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="e.g. Seal-in with E-stop"
            autoFocus
          />
          {label.length > 100 ? (
            <p className="text-body-sm text-fg-muted">{label.length} of 120 characters</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function MoreMenu({
  readOnly,
  autosave,
  onAutosaveChange,
  canDiscard,
  onDiscard,
  onOpenFile,
  exportVersion,
  onExport,
  moreRef,
  onShowShortcuts,
}: WorkspaceToolbarProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={moreRef} variant="ghost" size="icon-sm" aria-label="More editor actions">
          <EllipsisIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuCheckboxItem
          checked={autosave}
          onCheckedChange={(on) => onAutosaveChange(on === true)}
        >
          Autosave
        </DropdownMenuCheckboxItem>
        {readOnly ? null : (
          <>
            <DropdownMenuItem disabled={!canDiscard} onSelect={onDiscard}>
              <Undo2Icon aria-hidden="true" />
              Discard draft…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onOpenFile}>
              <FileUpIcon aria-hidden="true" />
              Open a .st file…
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem disabled={exportVersion === null} onSelect={onExport}>
          <DownloadIcon aria-hidden="true" />
          {exportVersion === null ? "Export: save a version first" : `Export v${exportVersion}…`}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onShowShortcuts}>
          <KeyboardIcon aria-hidden="true" />
          Keyboard shortcuts
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
