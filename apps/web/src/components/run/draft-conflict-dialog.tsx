"use client";

import type { ProgramDraft } from "@aiplc/ts-contracts";
import { useRef } from "react";

import { StEditor } from "@/components/editor/st-editor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatTime } from "@/lib/time";

export interface DraftConflictDialogProps {
  open: boolean;
  /** The server's copy; null when the draft was discarded elsewhere. */
  theirs: ProgramDraft | null;
  /** What this editor holds. */
  mine: string;
  /** The base version's text, shown as "the other copy" when it was discarded. */
  baseSource: string;
  onKeepMine: () => void;
  onUseTheirs: () => void;
  onClose: () => void;
  /** Wording for reuse (the local recovery copy compare, design spec §13.5). */
  title?: string;
  description?: string;
  keepLabel?: string;
  otherLabel?: string;
}

/**
 * "Your draft changed in another tab or device" (design spec §13.5): the Changes view between the
 * other copy and this one, and an explicit choice. Close is the initial focus; nothing is
 * overwritten until the engineer chooses.
 */
export function DraftConflictDialog({
  open,
  theirs,
  mine,
  baseSource,
  onKeepMine,
  onUseTheirs,
  onClose,
  title = "Your draft changed in another tab or device",
  description,
  keepLabel = "Keep mine",
  otherLabel = "Use the other copy",
}: DraftConflictDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const other = theirs ? theirs.source : baseSource;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[85dvh] w-[min(64rem,92vw)] max-w-none flex-col"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          closeRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? (
              <>
                {theirs
                  ? `The other copy was saved at ${formatTime(theirs.updated_at)}. `
                  : "The draft was discarded elsewhere. "}
                Left: the other copy. Right: yours. Choose which to keep; nothing is overwritten
                until you do.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex h-[50dvh] min-h-0 flex-col overflow-hidden rounded-sm border border-border">
          <StEditor
            value={mine}
            mode="diff"
            diffBase={other}
            ariaLabel="Changes between the other copy and yours"
            path="draft-conflict"
          />
        </div>
        <DialogFooter>
          <Button ref={closeRef} variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" onClick={onUseTheirs}>
            {otherLabel}
          </Button>
          <Button onClick={onKeepMine}>{keepLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
