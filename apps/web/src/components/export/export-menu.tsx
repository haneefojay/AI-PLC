"use client";

import type {
  ExportFormat,
  ExportFormatInfo,
  ExportReason,
  ExportVerification,
  ProgramExports,
} from "@aiplc/ts-contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheckIcon, DownloadIcon, LoaderCircleIcon, OctagonXIcon } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type RefObject } from "react";

import { DraftLabel } from "@/components/domain/draft-label";
import { ErrorState } from "@/components/domain/error-state";
import { ScriptedLabel } from "@/components/domain/scripted-label";
import { VerificationBadge, type VerificationLevel } from "@/components/domain/verification-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api/errors";
import { downloadExport, programExportsQuery, refusalReasons, saveFile } from "@/lib/api/exports";
import { formatDateTime } from "@/lib/time";

export interface ExportDialogProps {
  /** The saved version to export; a draft has no hash and no verdict, so it has no export. */
  programId: string;
  version: number;
  /** The run on the page. The dialog says when another run decides what the files say. */
  runId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What opened the dialog: the focus goes back there. */
  openerRef: RefObject<HTMLButtonElement | null>;
}

/** What the content needs: everything but the dialog's own state. */
type ExportTarget = Omit<ExportDialogProps, "open" | "onOpenChange" | "openerRef">;

/** The Export button and its dialog (design spec §17). */
export function ExportMenu({ className, ...props }: ExportTarget & { className?: string }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={buttonRef}
        size="sm"
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={className}
      >
        <DownloadIcon aria-hidden="true" />
        Export
      </Button>
      <ExportDialog {...props} open={open} onOpenChange={setOpen} openerRef={buttonRef} />
    </>
  );
}

/** The verification status first, then the files (design spec §17.2). */
export function ExportDialog({ open, onOpenChange, openerRef, ...props }: ExportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openerRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Export v{props.version}</DialogTitle>
          <DialogDescription className="text-body-sm">
            Every file starts with this version&apos;s verification result.
          </DialogDescription>
        </DialogHeader>
        <ExportContent {...props} onLeave={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ExportContent({
  programId,
  version,
  runId,
  onLeave,
}: ExportTarget & { onLeave: () => void }) {
  const query = useQuery(programExportsQuery(programId));
  const exports = query.data;
  if (query.isError && !exports) {
    return (
      <ErrorState
        title="Could not load the export"
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (!exports) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading the export">
        <Skeleton className="h-6 w-56 max-w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="export">
      <Status exports={exports} version={version} runId={runId} onLeave={onLeave} />
      <div className="flex flex-col">
        <p className="pb-2 text-body-sm text-fg-muted">
          Both files hold Structured Text.
          {exports.written_as === "ladder" ? " The ladder is not in them." : ""}
        </p>
        <ul aria-label="Formats" className="flex flex-col border-b border-border">
          {exports.formats.map((format) => (
            <FormatRow key={format.format} programId={programId} info={format} />
          ))}
        </ul>
      </div>
    </div>
  );
}

const LEVELS: Record<string, VerificationLevel> = {
  reference_plant: 3,
  composed_plant: 2,
  specification: 1,
};

function Status({
  exports,
  version,
  runId,
  onLeave,
}: {
  exports: ProgramExports;
  version: number;
  runId: string | undefined;
  onLeave: () => void;
}) {
  const { verification } = exports;
  return (
    <section aria-label="Verification" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <VerificationBadge
          outcome={verification.status}
          level={LEVELS[verification.verification_level ?? ""]}
        />
        <DraftLabel />
        <ScriptedLabel scripted={exports.scripted} />
      </div>
      <p className="text-body-md">
        <span className="text-fg-muted">The file says: </span>
        {verification.summary}
      </p>
      <DecidingRun verification={verification} version={version} runId={runId} onLeave={onLeave} />
    </section>
  );
}

function DecidingRun({
  verification,
  version,
  runId,
  onLeave,
}: {
  verification: ExportVerification;
  version: number;
  runId: string | undefined;
  onLeave: () => void;
}) {
  if (!verification.run_id) return null;
  const elsewhere = runId !== verification.run_id;
  return (
    <p className="text-body-sm text-fg-muted">
      From the run
      {verification.finished_at ? ` of ${formatDateTime(verification.finished_at)}` : ""}
      {verification.plant_name ? ` on ${verification.plant_name}` : ""}.{" "}
      {runId && elsewhere
        ? `This is not the run on this page. The newest run of v${version} that passed or failed decides what the file says. `
        : null}
      {elsewhere ? (
        <Link
          href={`/reports/${verification.run_id}`}
          onClick={onLeave}
          className="text-primary underline-offset-2 hover:underline"
        >
          Open its report
        </Link>
      ) : null}
    </p>
  );
}

const FORMATS: Record<ExportFormat, { name: string; text: string }> = {
  st: {
    name: "Structured Text",
    text: "The exact saved text under a header. Its I/O addresses are for the OpenPLC runtime: change them before use in another tool.",
  },
  "plcopen-xml": {
    name: "PLCopen XML",
    text: "For other IEC 61131-3 tools. It has no I/O addresses: link every point there before use. An input that is not linked reads FALSE.",
  },
};

function FormatRow({ programId, info }: { programId: string; info: ExportFormatInfo }) {
  const words = FORMATS[info.format];
  const id = useId();
  const download = useMutation({
    mutationFn: () => downloadExport(programId, info.format),
    onSuccess: (file) => saveFile(file, info.filename),
  });
  // The program is the same, but the API has the last word: it may refuse what it had offered.
  const reasons = info.available ? refusalReasons(download.error) : info.reasons;
  return (
    <li
      aria-labelledby={id}
      data-format={info.format}
      className="flex flex-col gap-2 border-t border-border py-3 sm:flex-row sm:items-start sm:gap-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 id={id} className="text-title-sm">
          {words.name}
        </h3>
        <p className="text-body-sm text-fg-muted">{words.text}</p>
        {reasons ? (
          <Reasons reasons={reasons} />
        ) : (
          <p className="font-mono text-code-sm break-all">{info.filename}</p>
        )}
        <p role="status" className="text-body-sm empty:hidden">
          {download.isSuccess ? (
            <span className="flex items-start gap-1.5">
              <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words">Downloaded {info.filename}</span>
            </span>
          ) : null}
        </p>
        {download.isError && !reasons ? <DownloadError error={download.error} /> : null}
      </div>
      {reasons ? null : (
        <Button
          size="sm"
          variant="outline"
          className="self-start aria-disabled:opacity-50"
          aria-label={`${download.isPending ? "Downloading…" : "Download"} ${words.name}`}
          // Stays focusable while it works, so the keyboard does not lose its place.
          aria-disabled={download.isPending || undefined}
          onClick={() => {
            if (!download.isPending) download.mutate();
          }}
        >
          {download.isPending ? (
            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          ) : (
            <DownloadIcon aria-hidden="true" />
          )}
          {download.isPending ? "Downloading…" : "Download"}
        </Button>
      )}
    </li>
  );
}

function Reasons({ reasons }: { reasons: readonly ExportReason[] }) {
  return (
    <div className="flex flex-col gap-1 text-body-sm">
      <p className="text-label-md">Not available for this program</p>
      <ul className="flex list-disc flex-col gap-0.5 pl-4">
        {reasons.map((reason, i) => (
          <li key={i}>
            {reason.line !== null ? `Line ${reason.line}: ` : ""}
            {reason.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DownloadError({ error }: { error: Error }) {
  const known = isApiError(error) ? error : null;
  const wait = known?.retryAfterSeconds;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-body-sm text-danger-text">
      <OctagonXIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">
        {known?.message ?? "The file could not be saved by the browser."}
        {wait ? ` Try again in ${wait} s.` : ""}
      </span>
    </p>
  );
}
