"use client";

import { FileCode2Icon, FilePenLineIcon, LockIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { StExample } from "@/components/editor/examples";
import { cn } from "@/lib/utils";

import type { ScratchFile } from "./playground-store";

export interface ExamplesPaneProps {
  examples: readonly StExample[];
  scratch: ScratchFile | null;
  /** What is open: an example id, "scratch", or nothing. */
  current: string | null;
  onOpenExample: (id: string) => void;
  onOpenScratch: () => void;
}

/**
 * The playground's left pane (design spec §6): the scratch file, then the shipped examples, which
 * open read-only. Each entry is a button; the open one is marked with `aria-current`.
 */
export function ExamplesPane({
  examples,
  scratch,
  current,
  onOpenExample,
  onOpenScratch,
}: ExamplesPaneProps) {
  return (
    <section aria-labelledby="pane-files" className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center border-b border-border px-3">
        <h2 id="pane-files" className="text-title-sm text-fg">
          Files
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-1">
        <h3 className="px-3 pt-2 pb-1 text-label-sm text-fg-muted">Your file</h3>
        {scratch ? (
          <ul>
            <li>
              <EntryButton
                current={current === "scratch"}
                onClick={onOpenScratch}
                icon={<FilePenLineIcon aria-hidden="true" />}
                title={scratch.fileName}
                mono
                detail="Scratch file, kept in this browser"
              />
            </li>
          </ul>
        ) : (
          <p className="px-3 pb-1 text-body-sm text-fg-muted">
            No scratch file yet. Edit a copy of an example or start from blank.
          </p>
        )}
        <h3 className="px-3 pt-3 pb-1 text-label-sm text-fg-muted">Examples</h3>
        <ul>
          {examples.map((example) => (
            <li key={example.id}>
              <EntryButton
                current={current === example.id}
                onClick={() => onOpenExample(example.id)}
                icon={<FileCode2Icon aria-hidden="true" />}
                title={example.title}
                detail={example.fileName}
                monoDetail
                trailing={<LockIcon aria-label="Read-only" className="text-fg-muted" />}
              />
            </li>
          ))}
        </ul>
      </div>
      <p className="shrink-0 border-t border-border px-3 py-2 text-body-sm text-fg-muted">
        Examples open read-only and compile clean. Your scratch file stays in this browser only.
      </p>
    </section>
  );
}

function EntryButton({
  current,
  onClick,
  icon,
  title,
  detail,
  mono = false,
  monoDetail = false,
  trailing,
}: {
  current: boolean;
  onClick: () => void;
  icon: ReactNode;
  title: string;
  detail: string;
  mono?: boolean;
  monoDetail?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={current ? "true" : undefined}
      className={cn(
        "relative flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-sunken focus-visible:-outline-offset-2 [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0",
        current &&
          "bg-sunken before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:bg-fg",
      )}
    >
      <span className="text-fg-muted">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate text-body-md text-fg", mono && "font-mono text-code-md")}>
          {title}
        </span>
        <span
          className={cn(
            "truncate text-body-sm text-fg-muted",
            monoDetail && "font-mono text-code-sm",
          )}
        >
          {detail}
        </span>
      </span>
      {trailing}
    </button>
  );
}
