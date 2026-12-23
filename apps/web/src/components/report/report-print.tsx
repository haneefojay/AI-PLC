"use client";

import "./report-print.css";

import type { LadderModel, ProgramVersion, RunReport } from "@aiplc/ts-contracts";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { DraftLabel } from "@/components/domain/draft-label";
import { scriptedWords } from "@/components/domain/scripted-label";
import { LadderSheet, usePrinting } from "@/components/ladder/ladder-print";
import { outcomeLook } from "@/components/run/outcome";
import { VerificationReport } from "@/components/run/verification-report";

import { StListing } from "./st-listing";

export interface ReportPrintProps {
  project: string;
  report: RunReport;
  timeLimitSeconds: number;
  headline: string | null;
  /** The agent's explanation, as on the page. */
  explanation: ReactNode;
  /** Undefined while it has not loaded; null when the run has no program. */
  program: ProgramVersion | null | undefined;
  /** Undefined while it has not loaded; null for a program written as ST. */
  ladder: LadderModel | null | undefined;
}

/** The report as printed (design spec §16.3). It is in the page only while printing. */
export function ReportPrint(props: ReportPrintProps) {
  const printing = usePrinting();
  if (!printing) return null;
  return createPortal(<ReportSheet {...props} />, document.body);
}

export function ReportSheet({
  project,
  report,
  timeLimitSeconds,
  headline,
  explanation,
  program,
  ladder,
}: ReportPrintProps) {
  const version = report.program ? `v${report.program.version}` : null;
  const missing = [
    program === undefined ? "the Structured Text" : null,
    program !== null && ladder === undefined ? "the ladder" : null,
  ].filter(Boolean);
  return (
    <div className="report-print light">
      <header className="flex flex-col gap-1 border-b border-border-strong pb-2">
        <h1 className="text-headline-lg">
          {project}
          {version ? ` · Program ${version}` : ""}
        </h1>
        <div>
          <DraftLabel />
        </div>
        {report.program ? (
          <p className="text-body-sm">
            sha256 <span className="font-mono break-all">{report.program.sha256}</span>
          </p>
        ) : null}
        {missing.length ? (
          <p className="text-body-sm">
            Not in this copy: {missing.join(" and ")} had not loaded when it was printed.
          </p>
        ) : null}
      </header>
      <VerificationReport report={report} timeLimitSeconds={timeLimitSeconds} headline={headline}>
        {explanation}
      </VerificationReport>
      {program ? (
        <section className="st-section">
          <h2 className="mb-2 text-headline-md">Structured Text of v{program.version}</h2>
          <StListing source={program.source} label={`Structured Text of v${program.version}`} />
        </section>
      ) : null}
      {program && ladder ? (
        <LadderSheet
          model={ladder}
          project={project}
          version={`v${program.version}`}
          hash={program.sha256}
          status={outcomeLook(report.status, report.failure_category).word}
          scripted={scriptedWords(program.scripted)}
        />
      ) : null}
    </div>
  );
}
