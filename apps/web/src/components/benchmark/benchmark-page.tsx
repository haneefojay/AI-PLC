"use client";

import dynamic from "next/dynamic";
import type { BenchmarkStage, BenchmarkSummary, BenchmarkSummaryItem } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import { ChartColumnIcon, InfoIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { formatClock } from "@/components/run/outcome";
import { AppShell } from "@/components/shell/app-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { benchmarkListQuery, benchmarkQuery } from "@/lib/api/benchmark";
import { formatDate, formatDateTime } from "@/lib/time";
import { useOnlineStatus } from "@/lib/use-online-status";

import { MatchedComparison, EstimateCell } from "./comparison";
import { taskCsv } from "./csv";
const Distributions = dynamic(() => import("./distributions").then((m) => m.Distributions), {
  loading: () => <p role="status">Loading chart…</p>,
});
import { CsvButton } from "./csv-button";
import { heldOutFaults, interval, PARTS, points, PRIMARY } from "./metrics";
import { TaskTable } from "./task-table";
const RateChart = dynamic(() => import("./rate-chart").then((m) => m.RateChart), {
  loading: () => <p role="status">Loading chart…</p>,
});
import { dropWords, rateWords, REASON_WORDS, STAGE_WORDS, preciseUsd } from "./words";

/** `/benchmark` (design spec §19): published results only, never a sample number. */
export function BenchmarkPage() {
  const list = useQuery(benchmarkListQuery);
  const [chosen, setChosen] = useState<string | null>(null);
  const items = list.data ?? [];
  const [other, setOther] = useState("none");
  const online = useOnlineStatus();
  const left = items.find((i) => i.id === chosen) ?? items[0];
  const right = items.find((i) => i.id === other && i.id !== left?.id);
  const id = left?.id;
  const detail = useQuery({ ...benchmarkQuery(id ?? ""), enabled: !!id });
  const failed = list.isError && !list.data ? list : detail.isError && !detail.data ? detail : null;

  let body: ReactNode;
  if (failed) {
    body = (
      <div className="p-4">
        <ErrorState
          title="Could not load the benchmark"
          error={failed.error}
          onRetry={() => void failed.refetch()}
          retrying={failed.isFetching}
        />
      </div>
    );
  } else if ((list.isPaused && !list.data) || (detail.isPaused && !detail.data)) {
    body = (
      <p role="status" className="p-4 text-body-md">
        Waiting for a connection to load the benchmark.
      </p>
    );
  } else if (list.isPending || (id && !detail.data)) {
    body = (
      <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading the benchmark">
        <Skeleton className="h-16 w-full max-w-2xl" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  } else if (!detail.data) {
    body = (
      <>
        <EmptyState
          icon={ChartColumnIcon}
          title="No benchmark result yet"
          titleAs="h2"
          description="This page shows how much the verification loop adds to what an AI model writes by itself. It stays empty until a real model has run the whole task set and the result has been published. Runs with the scripted model are never shown here."
        />
        <Methodology />
      </>
    );
  } else {
    body = (
      <>
        <Result key={id} summary={detail.data.summary} publishedAt={detail.data.published_at}>
          {right ? <MatchedComparison left={left} right={right} /> : null}
        </Result>
        <Methodology />
      </>
    );
  }

  return (
    <AppShell
      breadcrumb={
        <span aria-current="page" className="text-fg">
          Benchmark
        </span>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <header className="shrink-0 border-b border-border bg-panel px-4 pt-3 pb-2.5">
          <h1 className="text-headline-lg">Benchmark</h1>
          <p className="max-w-3xl text-body-md text-fg-muted">
            How does verification change the pass rate of the first ladder answer?
          </p>
          {items.length > 1 ? (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              <ResultPicker
                items={items}
                value={left.id}
                onChange={(id) => {
                  setChosen(id);
                  setOther("none");
                }}
              />
              <ResultPicker
                compare
                items={items.filter((i) => i.id !== left.id)}
                value={right?.id ?? "none"}
                onChange={setOther}
              />
            </div>
          ) : null}
          {(!online || list.isError) && list.data ? (
            <p role="status" className="pt-2 text-body-sm text-warning-text">
              {online ? "Could not refresh publications." : "Offline."} Showing the saved list of
              results.
            </p>
          ) : null}
        </header>
        {body}
      </div>
    </AppShell>
  );
}

function ResultPicker({
  compare = false,
  items,
  value,
  onChange,
}: {
  compare?: boolean;
  items: BenchmarkSummaryItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const label = compare ? "Compare with" : "Result";
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <span className="text-body-sm text-fg-muted">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          size="sm"
          aria-label={label}
          className="max-w-full min-w-0 max-sm:data-[size=sm]:h-auto max-sm:whitespace-normal max-sm:text-left [&>span]:min-w-0 [&>span]:wrap-anywhere"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-w-[calc(100vw-2rem)]">
          {compare ? <SelectItem value="none">No comparison</SelectItem> : null}
          {items.map((i) => (
            <SelectItem key={i.id} value={i.id} className="wrap-anywhere">
              {i.provider} / {i.model} · {i.task_set.version} · {formatDateTime(i.published_at)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Result({
  summary,
  publishedAt,
  children,
}: {
  summary: BenchmarkSummary;
  publishedAt: string;
  children: ReactNode;
}) {
  const stage = (name: BenchmarkStage) => summary.stages.find((s) => s.stage === name);
  const { model, effort } = summary;
  const stats = summary.statistics?.estimates;
  const primary = stats?.held_out[PRIMARY];
  const visible = stats?.visible[PRIMARY];
  const tasks = stats?.task_count ?? summary.tasks.filter((t) => t.results.length).length;
  const context = `${model.provider} / ${model.model} · ${summary.task_set.version} · ${tasks} scored tasks · ${summary.scored} repeats`;

  return (
    <>
      <section aria-labelledby="headline" className="flex flex-col gap-3 px-4 py-4">
        <h2 id="headline" className="sr-only">
          Result
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-body-md wrap-anywhere text-fg-muted">
            {model.model} ({model.provider}) · task set {summary.task_set.version} · {tasks} of{" "}
            {summary.task_set.tasks} tasks with scores · {summary.scored} of {summary.planned} task
            repeats scored · published {formatDate(publishedAt)}
          </p>
          {summary.scored > 0 ? (
            <CsvButton
              label="Task CSV"
              filename={`benchmark-${summary.benchmark_id}.csv`}
              content={() => taskCsv(summary)}
            />
          ) : null}
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:max-w-6xl">
          {primary ? (
            <div className="flex flex-col" data-headline="change">
              <span className="text-title-sm">Held-out change · first answer to repair</span>
              <span className="font-mono text-headline-lg">{points(primary.value)}</span>
              <span className="text-body-sm text-fg-muted">
                95% interval (pp) · {interval(primary)}
                {visible ? ` · Visible ${points(visible.value)}` : ""}
              </span>
            </div>
          ) : null}
          {(["repaired", "structured_text"] as const).map((name) => {
            const found = stage(name);
            return found ? (
              <div key={name} data-headline={name} className="flex flex-col">
                <span className="text-title-sm">
                  {name === "repaired"
                    ? "Agent with the verification loop"
                    : "Plain Structured Text"}{" "}
                  · held out
                </span>
                <span className="font-mono text-headline-lg tabular-nums">
                  {rateWords(found.held_out)}
                </span>
                <span className="text-body-sm text-fg-muted">
                  Visible scenarios <span className="font-mono">{rateWords(found.visible)}</span>
                </span>
              </div>
            ) : null;
          })}
        </div>
        {!primary ? (
          <p className="text-body-sm text-fg-muted">
            Paired estimates are unavailable for this result.
          </p>
        ) : null}
        {summary.descriptive_only ? (
          <p className="flex items-center gap-2 text-body-md">
            <InfoIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
            One repeat: these numbers describe this run and prove no difference.
          </p>
        ) : null}
      </section>

      {children}
      <Block title="By stage">
        <p className="px-4 pb-2 text-body-sm text-fg-muted">
          Full result for {model.model}. Brackets show 95% confidence intervals in percent. Changes
          use percentage points (pp).
        </p>
        <div className="grid items-start gap-6 px-4 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <RateChart summary={summary} context={context} />
          <StageTable summary={summary} />
        </div>
      </Block>

      <Block title="Distributions">
        <Distributions summary={summary} context={context} />
      </Block>
      <Block title="Fault cases and failures">
        <p className="px-4 pb-2 text-body-sm text-fg-muted">
          Each fault case is one scenario. Failure reasons count task repeats, with one reason per
          failed repeat for each stage and scenario group.
        </p>
        <div className="px-2">
          <FaultTable summary={summary} />
        </div>
      </Block>
      <Block title="Gained and lost between stages">
        <div className="px-2">
          <Table aria-label="Gained and lost between stages">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>From, to</TableHead>
                <TableHead>Scenarios</TableHead>
                <TableHead className="text-right">Change · 95% interval (pp)</TableHead>
                <TableHead>Gained</TableHead>
                <TableHead>Lost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.comparisons.flatMap((c) =>
                PARTS.map((part) => (
                  <TableRow key={`${c.before}-${c.after}-${part}`}>
                    <TableCell>
                      {STAGE_WORDS[c.before].name} → {STAGE_WORDS[c.after].name}
                    </TableCell>
                    <TableCell>{part === "held_out" ? "Held out" : "Visible"}</TableCell>
                    <EstimateCell change estimate={stats?.[part][`${c.after}_minus_${c.before}`]} />
                    <TableCell className="whitespace-normal">
                      <Tasks ids={c[part].gained} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Tasks ids={c[part].lost} />
                    </TableCell>
                  </TableRow>
                )),
              )}
            </TableBody>
          </Table>
        </div>
      </Block>

      <Block title="Per task">
        <p className="px-4 pb-2 text-body-sm text-fg-muted">
          Expand a task for repeat outcomes and costs. In the CSV, the three ladder stages share one
          agent run. Count its cost once.
        </p>
        <div className="px-2">
          <TaskTable summary={summary} />
        </div>
      </Block>

      <Block title="Dropped repeats">
        {summary.dropped.length ? (
          <ul className="flex flex-col gap-1 px-4 text-body-md">
            {summary.dropped.map((d) => (
              <li key={`${d.task}#${d.repeat}`}>
                <span className="font-mono text-code-md">
                  {d.task}#{d.repeat}
                </span>
                : {dropWords(d.reason)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 text-body-md text-fg-muted">
            None. A repeat is dropped only for a fault that is not the model&apos;s.
          </p>
        )}
      </Block>

      <Block title="Effort, cost and settings">
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1 px-4 text-body-md">
          <Fact name="Average agent run">
            {effort.mean_rounds !== null && effort.mean_seconds !== null
              ? `${effort.mean_rounds.toFixed(1)} rounds, ${formatClock(effort.mean_seconds)}`
              : "Nothing counted"}
          </Fact>
          <Fact name="Agent">
            {effort.agent_calls} calls · {effort.agent_tokens.toLocaleString("en-GB")} tokens ·{" "}
            {preciseUsd(effort.agent_cost_usd)}
          </Fact>
          <Fact name="Baseline">
            {effort.baseline_tokens.toLocaleString("en-GB")} tokens ·{" "}
            {preciseUsd(effort.baseline_cost_usd)}
          </Fact>
          <Fact name="Whole benchmark">
            {preciseUsd(effort.total_cost_usd)}, dropped repeats included
          </Fact>
          <Fact name="Limits">
            {model.round_cap} rounds · {model.ladder_retries} corrections of a refused ladder ·{" "}
            {model.max_output_tokens.toLocaleString("en-GB")} output tokens ·{" "}
            {model.timeout_seconds} s per call
          </Fact>
          <Fact name="Repeats and seed">
            {summary.repeats} · {summary.seed}
          </Fact>
          <Fact name="Prompt versions">
            Ladder {model.prompt_version} · Structured Text {model.st_prompt_version}
          </Fact>
          {stats ? (
            <Fact name="Bootstrap">
              {stats.draws
                ? `${stats.draws.toLocaleString("en-GB")} whole-task samples · seed ${stats.seed}`
                : "No interval for this sample"}
            </Fact>
          ) : null}
          {summary.environment ? (
            <Fact name="Tools">
              {summary.environment.compiler} · OpenPLC {summary.environment.runtime_version} ·
              simulator {summary.environment.simulator_version}
            </Fact>
          ) : null}
          <Fact name="Task set hash">
            <span className="font-mono text-code-sm break-all">{summary.task_set.sha256}</span>
          </Fact>
        </dl>
      </Block>
    </>
  );
}

function StageTable({ summary }: { summary: BenchmarkSummary }) {
  return (
    <Table aria-label="Pass rates by stage">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Stage</TableHead>
          <TableHead className="text-right">Held out</TableHead>
          <TableHead className="text-right">Visible</TableHead>
          <TableHead className="text-right">Compiled</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.stages.map((s) => (
          <TableRow key={s.stage} data-stage={s.stage} className="align-top">
            <TableCell>{STAGE_WORDS[s.stage].name}</TableCell>
            {PARTS.map((part) => (
              <TableCell key={part} className="text-right font-mono text-code-sm">
                {rateWords(s[part])}
                <div className="text-fg-muted">
                  {interval(summary.statistics?.estimates[part][s.stage])}
                </div>
              </TableCell>
            ))}
            <TableCell className="text-right font-mono text-code-sm">
              {rateWords(s.compiled)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function FaultTable({ summary }: { summary: BenchmarkSummary }) {
  return (
    <Table aria-label="Fault cases and failure reasons">
      <TableHeader>
        <TableRow>
          <TableHead>Stage</TableHead>
          <TableHead>Scenarios</TableHead>
          <TableHead className="text-right">Fault cases passed</TableHead>
          {Object.values(REASON_WORDS).map((label) => (
            <TableHead key={label} className="text-right">
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.stages.flatMap((s) =>
          PARTS.map((part) => {
            const held = part === "held_out";
            const reasons = held ? s.reasons_held_out : s.reasons_visible;
            return (
              <TableRow key={s.stage + part}>
                <TableCell>{STAGE_WORDS[s.stage].name}</TableCell>
                <TableCell>{held ? "Held out" : "Visible"}</TableCell>
                <TableCell className="text-right font-mono">
                  {rateWords(held ? heldOutFaults(summary, s.stage) : s.fault_scenarios)}
                </TableCell>
                {Object.keys(REASON_WORDS).map((key) => (
                  <TableCell key={key} className="text-right font-mono">
                    {reasons[key as keyof typeof REASON_WORDS] ?? 0}
                  </TableCell>
                ))}
              </TableRow>
            );
          }),
        )}
      </TableBody>
    </Table>
  );
}

function Tasks({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="text-fg-muted">None</span>;
  return (
    <>
      {ids.length} <span className="font-mono text-code-sm">({ids.join(", ")})</span>
    </>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-muted">{name}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-border bg-panel py-4">
      <h2 className="px-4 pb-3 text-headline-md">{title}</h2>
      {children}
    </section>
  );
}

/** How it was measured and what it does not say (docs/specs/benchmark.md §3 to §9). */
function Methodology() {
  return (
    <Block title="How it is measured">
      <div className="flex max-w-3xl flex-col gap-3 px-4 text-body-md">
        <p>
          The agent and a plain baseline get the same tasks, the same model and the same settings.
          One agent run gives three results, and one more answer gives the baseline.
        </p>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1">
          {Object.entries(STAGE_WORDS).map(([key, { name, what }]) => (
            <Fact key={key} name={name}>
              {what}
            </Fact>
          ))}
        </dl>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            A program passes when every check and safety rule passes in every scenario it is judged
            on.
          </li>
          <li>
            The model works with the visible scenarios. The held-out scenario is never sent to it,
            and its pass rate is the headline.
          </li>
          <li>
            The held-out change compares the repaired ladder with the first answer. Comparing repair
            with the valid ladder isolates simulation feedback. The separate Structured Text answer
            also changes language.
          </li>
          <li>
            Intervals resample whole tasks. They require at least two scored tasks and repeated
            scores for at least one task. Matched comparisons use only shared scored task repeats.
          </li>
          <li>
            Both rates are always shown with their counts. A repeat that is lost to a fault which is
            not the model&apos;s is dropped from every stage and named.
          </li>
        </ul>
        <h3 className="text-title-sm">What it does not say</h3>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            Each repeat tests the same requirements again. The results describe this task set and
            may differ on other processes.
          </li>
          <li>
            One held-out scenario per task tests a new condition. It cannot establish correctness
            under every condition.
          </li>
          <li>
            Nothing here says that a program is ready for a real plant. Every program is a draft
            that requires engineer review.
          </li>
        </ul>
      </div>
    </Block>
  );
}
