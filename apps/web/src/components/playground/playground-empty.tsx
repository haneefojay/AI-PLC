"use client";

import { ClipboardPasteIcon, FilePlusIcon, FileUpIcon, FilePenLineIcon } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";

import type { StExample } from "@/components/editor/examples";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import type { ScratchFile } from "./playground-store";

export interface PlaygroundEmptyProps {
  examples: readonly StExample[];
  scratch: ScratchFile | null;
  onStartBlank: () => void;
  onPaste: () => void;
  onChooseFile: () => void;
  onDropFile: (file: File) => void;
  onOpenExample: (id: string) => void;
  onOpenScratch: () => void;
}

/**
 * The playground with nothing open (design spec §6, `empty`): what it does, the ways to start, and
 * the examples. A `.st` file can be dropped anywhere on it.
 */
export function PlaygroundEmpty({
  examples,
  scratch,
  onStartBlank,
  onPaste,
  onChooseFile,
  onDropFile,
  onOpenExample,
  onOpenScratch,
}: PlaygroundEmptyProps) {
  const [dragging, setDragging] = useState(false);

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <div
      data-slot="playground-empty"
      data-dragging={dragging ? "true" : "false"}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) onDropFile(file);
      }}
      className={cn(
        "min-h-0 flex-1 overflow-auto border border-transparent bg-panel",
        dragging && "border-dashed border-primary bg-sunken",
      )}
    >
      <div className="flex max-w-2xl flex-col gap-5 p-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-headline-md text-fg">
            Write Structured Text, check it with the real compiler
          </h2>
          <p className="max-w-prose text-body-md text-fg-muted">
            Programs are compiled by the same pinned IEC 61131-3 compiler that verifies
            agent-written logic, and its errors appear on the lines they belong to. Nothing here
            runs on a controller.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scratch ? (
            <Button onClick={onOpenScratch}>
              <FilePenLineIcon aria-hidden="true" />
              Continue with <span className="font-mono">{scratch.fileName}</span>
            </Button>
          ) : null}
          <Button variant={scratch ? "outline" : "default"} onClick={onStartBlank}>
            <FilePlusIcon aria-hidden="true" />
            Start from blank
          </Button>
          <Button variant="outline" onClick={onPaste}>
            <ClipboardPasteIcon aria-hidden="true" />
            Paste a program
          </Button>
          <Button variant="outline" onClick={onChooseFile}>
            <FileUpIcon aria-hidden="true" />
            Open a .st file
          </Button>
        </div>
        <p className="-mt-3 text-body-sm text-fg-muted">
          Or drop a <span className="font-mono">.st</span> file here.
        </p>

        <div className="flex flex-col gap-2">
          <h3 className="text-title-sm text-fg">Examples</h3>
          <ul className="flex flex-col divide-y divide-border rounded border border-border">
            {examples.map((example) => (
              <li key={example.id}>
                <button
                  type="button"
                  onClick={() => onOpenExample(example.id)}
                  className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-sunken focus-visible:-outline-offset-2"
                >
                  <span className="flex items-baseline gap-2">
                    <span className="text-body-md text-fg">{example.title}</span>
                    <span className="font-mono text-code-sm text-fg-muted">{example.fileName}</span>
                  </span>
                  <span className="text-body-sm text-fg-muted">{example.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Paste a program into a new scratch file. */
export function PasteDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (source: string) => void;
}) {
  const [text, setText] = useState("");
  const fieldId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setText("");
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="sm:max-w-2xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          textRef.current?.focus();
        }}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            onSubmit(text);
            setText("");
          }}
        >
          <DialogHeader>
            <DialogTitle>Paste a program</DialogTitle>
            <DialogDescription>
              It opens as your scratch file, kept in this browser.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId}>Structured Text</Label>
            <Textarea
              id={fieldId}
              ref={textRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={14}
              className="font-mono text-code-md"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim()}>
              Open as scratch file
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
