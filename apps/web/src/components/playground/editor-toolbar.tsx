"use client";

import {
  ClipboardPasteIcon,
  CopyPlusIcon,
  DownloadIcon,
  EllipsisIcon,
  FilePlusIcon,
  FileUpIcon,
  KeyboardIcon,
  LoaderCircleIcon,
  LockIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlayIcon,
} from "lucide-react";
import { useId } from "react";

import { StatusBadge } from "@/components/domain/status-badge";
import type { AutoCompilePause } from "@/components/editor/use-compile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsApple } from "@/lib/use-platform";
import { cn } from "@/lib/utils";

import type { SummaryLabel } from "./compile-summary";
import { modifierLabel, PLAYGROUND_SHORTCUTS, shortcutText } from "./shortcuts-dialog";

export type PlaygroundView = "edit" | "diff";

const PAUSE_REASONS: Record<Exclude<AutoCompilePause, null>, string> = {
  offline: "while offline",
  rate_limited: "until the compile limit resets",
  too_large: "while the program is over 64 KiB",
};

export interface EditorToolbarProps {
  fileName: string;
  readOnly: boolean;
  badge: SummaryLabel | null;
  /** "Changes vs example" is offered for a scratch file copied from an example. */
  canDiff: boolean;
  view: PlaygroundView;
  onViewChange: (view: PlaygroundView) => void;
  autoCompile: boolean;
  onAutoCompileChange: (on: boolean) => void;
  autoPaused: AutoCompilePause;
  compiling: boolean;
  rateLimitSecondsLeft: number;
  canCompile: boolean;
  onCompile: () => void;
  onEditCopy: () => void;
  filesOpen: boolean;
  onToggleFiles: () => void;
  onStartBlank: () => void;
  onPaste: () => void;
  onChooseFile: () => void;
  onDownload: () => void;
  onShowShortcuts: () => void;
}

/** The editor toolbar (design spec §6): file, compile state, view, and the compile controls. */
export function EditorToolbar(props: EditorToolbarProps) {
  const {
    fileName,
    readOnly,
    badge,
    canDiff,
    view,
    onViewChange,
    autoCompile,
    onAutoCompileChange,
    autoPaused,
    compiling,
    rateLimitSecondsLeft,
    canCompile,
    onCompile,
    onEditCopy,
    filesOpen,
    onToggleFiles,
  } = props;
  const apple = useIsApple();
  const autoId = useId();
  const compileKeys = shortcutText(PLAYGROUND_SHORTCUTS[0]!.keys, apple);

  return (
    <div
      role="toolbar"
      aria-label="Editor"
      className="flex h-9 shrink-0 items-center gap-2 border-b border-border bg-panel px-2"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={filesOpen ? "Hide files" : "Show files"}
            aria-expanded={filesOpen}
            aria-controls="playground-files"
            onClick={onToggleFiles}
          >
            {filesOpen ? (
              <PanelLeftCloseIcon aria-hidden="true" />
            ) : (
              <PanelLeftOpenIcon aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{filesOpen ? "Hide files" : "Show files"}</TooltipContent>
      </Tooltip>

      <span className="min-w-0 truncate font-mono text-code-md text-fg">{fileName}</span>
      {readOnly ? (
        <Badge variant="outline">
          <LockIcon aria-hidden="true" />
          Read-only
        </Badge>
      ) : badge ? (
        <StatusBadge tone={badge.tone} label={badge.label} busy={badge.busy} />
      ) : null}

      <div className="ml-auto flex items-center gap-2">
        {canDiff ? (
          <div
            role="group"
            aria-label="View"
            className="flex items-center rounded-sm border border-border bg-sunken p-0.5"
          >
            {(
              [
                ["edit", "Edit"],
                ["diff", "Changes vs example"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => onViewChange(value)}
                className={cn(
                  "h-6 rounded-sm border border-transparent px-2 text-label-md text-fg-muted hover:text-fg",
                  view === value && "border-border bg-panel text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {readOnly ? (
          <Button size="sm" onClick={onEditCopy}>
            <CopyPlusIcon aria-hidden="true" />
            Edit a copy
          </Button>
        ) : (
          <>
            <label
              htmlFor={autoId}
              className="flex cursor-pointer items-center gap-1.5 text-body-sm whitespace-nowrap text-fg"
            >
              <input
                id={autoId}
                type="checkbox"
                checked={autoCompile}
                onChange={(event) => onAutoCompileChange(event.target.checked)}
                className="size-3.5 accent-primary"
              />
              Compile when I pause
              {autoCompile && autoPaused ? (
                <span className="text-fg-muted">
                  (paused<span className="sr-only"> {PAUSE_REASONS[autoPaused]}</span>)
                </span>
              ) : null}
            </label>
            <Tooltip>
              <TooltipTrigger asChild>
                {/* A wrapper keeps the tooltip reachable while the button is disabled. */}
                <span tabIndex={canCompile ? -1 : 0} className="inline-flex rounded-sm">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onCompile}
                    disabled={!canCompile}
                    aria-keyshortcuts={apple ? "Meta+B F7" : "Control+B F7"}
                  >
                    {compiling ? (
                      <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                    ) : (
                      <PlayIcon aria-hidden="true" />
                    )}
                    {compiling
                      ? "Compiling"
                      : rateLimitSecondsLeft > 0
                        ? `Compile in ${rateLimitSecondsLeft} s`
                        : "Compile"}
                    {!compiling && rateLimitSecondsLeft === 0 ? (
                      <kbd className="font-mono text-code-sm text-fg-muted">
                        {modifierLabel(apple)} B
                      </kbd>
                    ) : null}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>Compile now ({compileKeys})</TooltipContent>
            </Tooltip>
          </>
        )}

        <MoreMenu {...props} />
      </div>
    </div>
  );
}

function MoreMenu({
  fileName,
  onStartBlank,
  onPaste,
  onChooseFile,
  onDownload,
  onShowShortcuts,
}: EditorToolbarProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="More file actions">
          <EllipsisIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onStartBlank}>
          <FilePlusIcon aria-hidden="true" />
          New blank file
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onPaste}>
          <ClipboardPasteIcon aria-hidden="true" />
          Paste a program…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onChooseFile}>
          <FileUpIcon aria-hidden="true" />
          Open a .st file…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onDownload}>
          <DownloadIcon aria-hidden="true" />
          Download <span className="font-mono">{fileName}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onShowShortcuts}>
          <KeyboardIcon aria-hidden="true" />
          Keyboard shortcuts
          <DropdownMenuShortcut>?</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
