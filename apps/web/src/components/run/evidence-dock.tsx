"use client";

import type { PlantDetail, RunReport } from "@aiplc/ts-contracts";
import { CircleCheckIcon, CircleIcon, LockIcon, OctagonXIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

import { resultWords, type AssertionResults } from "./assertion-results";
import { shortSha } from "./outcome";
import type { TraceTarget } from "./verification-report";

export type DockTab = "assertions" | "trace" | "problems" | "log";

export interface EvidenceDockProps {
  tab: DockTab;
  onTabChange: (tab: DockTab) => void;
  /** "Run of v4 · 10:14", at the header's right; null with no run. */
  runLabel: string | null;
  /** The scenario select (shown with the run label). */
  scenarioSelect?: ReactNode;
  plant: PlantDetail | null | undefined;
  results: AssertionResults | null;
  live: boolean;
  scenariosTotal: number;
  selectedAssertion: string | null;
  onSelectAssertion: (id: string | null) => void;
  onShowInTrace: (target: TraceTarget) => void;
  /** The finished run's report, for the side panel. */
  report: RunReport | null;
  onOpenReport?: () => void;
  problemCount: number | null;
  problemsTabRef?: Ref<HTMLButtonElement>;
  trace: ReactNode;
  problems: ReactNode;
  log: ReactNode;
  onEscape: () => void;
}

/** The evidence dock (design spec §5.5, §13.6). */
export function EvidenceDock({ problemsTabRef, ...props }: EvidenceDockProps) {
  const failed = props.results
    ? [...props.results.values()].filter((r) => r.failedIn.length).length
    : 0;
  return (
    <Tabs
      value={props.tab}
      onValueChange={(value) => props.onTabChange(value as DockTab)}
      className="flex h-full min-h-0 flex-col gap-0 bg-panel"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          props.onEscape();
        }
      }}
    >
      <div className="flex h-8 shrink-0 items-end gap-2 border-b border-border px-2">
        <TabsList variant="line" aria-label="Evidence" className="h-8 border-b-0">
          <TabsTrigger
            value="assertions"
            aria-label={failed ? `Assertions, ${failed} failed` : undefined}
          >
            Assertions
            {failed ? <Badge variant="danger">{failed}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="trace">Trace &amp; plant</TabsTrigger>
          <TabsTrigger
            value="problems"
            ref={problemsTabRef}
            aria-label={props.problemCount !== null ? `Problems, ${props.problemCount}` : undefined}
          >
            Problems
            {props.problemCount !== null ? (
              <Badge variant="neutral">{props.problemCount}</Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="log">Run log</TabsTrigger>
        </TabsList>
        {props.runLabel ? (
          <div className="ml-auto flex h-8 items-center gap-2 text-body-sm text-fg-muted">
            <span>{props.runLabel}</span>
            {props.scenarioSelect}
          </div>
        ) : null}
      </div>
      <TabsContent value="assertions" className="min-h-0 overflow-hidden">
        <AssertionsTab {...props} />
      </TabsContent>
      <TabsContent value="trace" className="min-h-0 overflow-hidden">
        {props.trace}
      </TabsContent>
      {/* Problems stays mounted so its live region keeps announcing results. */}
      <TabsContent
        value="problems"
        forceMount
        className="min-h-0 overflow-auto data-[state=inactive]:hidden"
      >
        {props.problems}
      </TabsContent>
      <TabsContent value="log" className="min-h-0 overflow-hidden">
        {props.log}
      </TabsContent>
    </Tabs>
  );
}

function AssertionsTab({
  plant,
  results,
  live,
  scenariosTotal,
  selectedAssertion,
  onSelectAssertion,
  onShowInTrace,
  report,
  onOpenReport,
}: Omit<EvidenceDockProps, "problemsTabRef">) {
  const wide = useMediaQuery("(min-width: 1280px)");
  if (!plant) {
    return (
      <p className="p-3 text-body-md text-fg-muted">
        {plant === null
          ? "Choose a plant in the run bar to see its assertions."
          : "Loading the plant…"}
      </p>
    );
  }
  const rows = [
    ...plant.definition.assertions.map((a) => ({ id: a.id, text: a.text, fixed: false })),
    ...plant.safety_rules.map((r) => ({ id: r.id, text: r.text, fixed: true })),
  ];
  const selected = selectedAssertion ? results?.get(selectedAssertion) : undefined;
  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col overflow-auto">
        {!results ? (
          <p className="border-b border-border px-3 py-1.5 text-body-sm text-fg-muted">
            Run the program to check these assertions and record a trace.
          </p>
        ) : null}
        <Table aria-label="Assertions">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>ID</TableHead>
              <TableHead className="w-full">Rule</TableHead>
              <TableHead>Result</TableHead>
              <TableHead className="text-right">Checks</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const summary = results?.get(row.id);
              const result = results
                ? resultWords(summary, scenariosTotal, live)
                : { status: "not_run" as const, words: "Not run" };
              const Icon =
                result.status === "passed"
                  ? CircleCheckIcon
                  : result.status === "failed"
                    ? OctagonXIcon
                    : CircleIcon;
              const isSelected = row.id === selectedAssertion;
              return (
                <TableRow
                  key={row.id}
                  data-state={isSelected ? "selected" : undefined}
                  aria-selected={isSelected}
                  tabIndex={0}
                  className="cursor-pointer"
                  onClick={() => onSelectAssertion(isSelected ? null : row.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectAssertion(isSelected ? null : row.id);
                    }
                  }}
                >
                  <TableCell className="font-mono">{row.id}</TableCell>
                  <TableCell className="whitespace-normal">
                    {row.fixed ? (
                      <span className="mr-1 inline-flex items-center gap-1 text-label-sm text-fg-muted">
                        <LockIcon aria-hidden="true" className="size-3" />
                        Safety rule: fixed ·
                      </span>
                    ) : null}
                    {row.text}
                  </TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 whitespace-nowrap text-label-md",
                        result.status === "passed" && "text-success-text",
                        result.status === "failed" && "text-danger-text",
                        (result.status === "pending" || result.status === "not_run") &&
                          "text-fg-muted",
                      )}
                    >
                      <Icon aria-hidden="true" className="size-3.5" />
                      {result.words}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {summary ? summary.checks : "—"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {selectedAssertion ? (
          <section
            aria-label={`${selectedAssertion} by scenario`}
            className="border-t border-border px-3 py-2"
          >
            <h3 className="pb-1 text-title-sm">
              <span className="font-mono">{selectedAssertion}</span> by scenario
            </h3>
            {selected ? (
              <ul className="flex flex-col gap-1 text-body-sm">
                {[...selected.byScenario.entries()].map(([scenario, r]) =>
                  r.failures.length ? (
                    r.failures.map((f, i) => (
                      <li key={`${scenario}-${i}`} className="flex flex-wrap items-center gap-2">
                        <OctagonXIcon aria-hidden="true" className="size-3.5 text-danger-text" />
                        <span className="font-mono">{scenario}</span>·
                        <span className="font-mono tabular-nums">
                          {(f.start_ms / 1000).toFixed(2)} s to {(f.end_ms / 1000).toFixed(2)} s
                        </span>
                        · <span>{f.message}</span>
                        <Button
                          variant="link"
                          size="xs"
                          className="h-auto p-0"
                          onClick={() =>
                            onShowInTrace({ scenario, startMs: f.start_ms, endMs: f.end_ms })
                          }
                        >
                          Show in trace
                        </Button>
                      </li>
                    ))
                  ) : (
                    <li key={scenario} className="flex items-center gap-2">
                      <CircleCheckIcon aria-hidden="true" className="size-3.5 text-success-text" />
                      <span className="font-mono">{scenario}</span>· Passed
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <p className="text-body-sm text-fg-muted">{live ? "Pending" : "Not run"}</p>
            )}
          </section>
        ) : null}
      </div>
      {wide && report ? (
        <aside
          aria-label="Run summary"
          className="flex w-64 shrink-0 flex-col gap-2 overflow-auto border-l border-border px-3 py-2 text-body-sm"
        >
          <p>
            <span className="text-fg-muted">Level: </span>reference plant, level 3
          </p>
          <p>
            <span className="text-fg-muted">Scenarios: </span>
            {report.summary.scenarios_total - report.summary.scenarios_not_run} of{" "}
            {report.summary.scenarios_total} run
          </p>
          <p>
            <span className="text-fg-muted">Faults covered: </span>
            {[...new Set(report.scenarios.flatMap((s) => s.faults))].join(", ") || "none"}
          </p>
          <p>
            <span className="text-fg-muted">Program: </span>v{report.program.version} ·{" "}
            <span className="font-mono" title={report.program.sha256}>
              {shortSha(report.program.sha256)}
            </span>
          </p>
          {onOpenReport ? (
            <div>
              <Button size="xs" variant="outline" onClick={onOpenReport}>
                Open report
              </Button>
            </div>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
