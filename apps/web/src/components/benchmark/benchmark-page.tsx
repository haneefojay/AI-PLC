"use client";

import type {
  BenchmarkPart,
  BenchmarkStage,
  BenchmarkSummary,
  BenchmarkSummaryItem,
} from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import { ChartColumnIcon, CheckIcon, InfoIcon, XIcon } from "lucide-react";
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
import { formatDate } from "@/lib/time";

import { RateChart } from "./rate-chart";
import { dropWords, rateWords, REASON_WORDS, STAGE_WORDS, usd } from "./words";

/** `/benchmark` (design spec §16.4): published results only, never a sample number. */
export function BenchmarkPage() {
  const list = useQuery(benchmarkListQuery);
  const [chosen, setChosen] = useState<string | null>(null);
  const items = list.data ?? [];
  const id = chosen ?? items[0]?.id ?? null;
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
        {items.length > 1 ? <ResultPicker items={items} value={id!} onChange={setChosen} /> : null}
        <Result summary={detail.data.summary} publishedAt={detail.data.published_at} />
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
            Ten fixed control tasks, judged by the same compiler, PLC runtime, simulator and checks
            as every run.
          </p>
        </header>
        {body}
      </div>
    </AppShell>
  );
}

function ResultPicker({
  items,
  value,
  onChange,
}: {
  items: BenchmarkSummaryItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 px-4 pt-3">
      <span className="text-body-sm text-fg-muted">Result</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" aria-label="Result">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.id} value={i.id}>
              {formatDate(i.published_at)} · {i.model} · task set {i.task_set.version}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Result({ summary, publishedAt }: { summary: BenchmarkSummary; publishedAt: string }) {
  const stage = (name: BenchmarkStage) => summary.stages.find((s) => s.stage === name);
  const { model, effort } = summary;
  return (
    <>
      <section aria-labelledby="headline" className="flex flex-col gap-3 px-4 py-4">
        <h2 id="headline" className="sr-only">
          Result
        </h2>
        <p className="text-body-md text-fg-muted">
          {model.model} ({model.provider}) · task set {summary.task_set.version} · {summary.scored}{" "}
          of {summary.planned} task repeats scored · published {formatDate(publishedAt)}
        </p>
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          {(["repaired", "structured_text"] as const).map((name) => {
            const found = stage(name);
            return found ? (
              <div key={name} data-headline={name} className="flex flex-col">
                <span className="text-title-sm">
                  {name === "repaired"
                    ? "Agent with the verification loop"
                    : "Plain Structured Text"}
                </span>
                <span className="font-mono text-headline-lg tabular-nums">
                  {rateWords(found.held_out)}
                </span>
                <span className="text-body-sm text-fg-muted">
                  passed the held-out scenario · visible scenarios{" "}
                  <span className="font-mono">{rateWords(found.visible)}</span>
                </span>
              </div>
            ) : null;
          })}
        </div>
        {summary.descriptive_only ? (
          <p className="flex items-center gap-2 text-body-md">
            <InfoIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
            One repeat: these numbers describe this run and prove no difference.
          </p>
        ) : null}
      </section>

      <Block title="By stage">
        <div className="grid items-start gap-6 px-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <RateChart stages={summary.stages} />
          <StageTable summary={summary} />
        </div>
      </Block>

      <Block title="Gained and lost between stages">
        <div className="px-2">
          <Table aria-label="Gained and lost between stages">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>From, to</TableHead>
                <TableHead>Scenarios</TableHead>
                <TableHead>Gained</TableHead>
                <TableHead>Lost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.comparisons.flatMap((c) =>
                (["held_out", "visible"] as const).map((part) => (
                  <TableRow key={`${c.before}-${c.after}-${part}`}>
                    <TableCell>
                      {STAGE_WORDS[c.before].name} → {STAGE_WORDS[c.after].name}
                    </TableCell>
                    <TableCell>{part === "held_out" ? "Held out" : "Visible"}</TableCell>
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
            {usd(effort.agent_cost_usd)}
          </Fact>
          <Fact name="Baseline">
            {effort.baseline_tokens.toLocaleString("en-GB")} tokens ·{" "}
            {usd(effort.baseline_cost_usd)}
          </Fact>
          <Fact name="Whole benchmark">{usd(effort.total_cost_usd)}, dropped repeats included</Fact>
          <Fact name="Limits">
            {model.round_cap} rounds · {model.ladder_retries} corrections of a refused ladder ·{" "}
            {model.max_output_tokens.toLocaleString("en-GB")} output tokens ·{" "}
            {model.timeout_seconds} s per call
          </Fact>
          <Fact name="Repeats and seed">
            {summary.repeats} · {summary.seed}
          </Fact>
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
          <TableHead>Held out</TableHead>
          <TableHead>Visible</TableHead>
          <TableHead>Compiled</TableHead>
          <TableHead>Fault scenarios</TableHead>
          <TableHead>Why it failed, held out</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.stages.map((s) => (
          <TableRow key={s.stage} data-stage={s.stage} className="align-top">
            <TableCell title={STAGE_WORDS[s.stage].what}>{STAGE_WORDS[s.stage].name}</TableCell>
            {[s.held_out, s.visible, s.compiled, s.fault_scenarios].map((rate, i) => (
              <TableCell key={i} className="font-mono text-code-sm">
                {rateWords(rate)}
              </TableCell>
            ))}
            <TableCell className="text-body-sm whitespace-normal">
              {Object.entries(s.reasons_held_out)
                .filter(([, n]) => n)
                .map(([r, n]) => `${REASON_WORDS[r as keyof typeof REASON_WORDS]}: ${n}`)
                .join(" · ") || "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function TaskTable({ summary }: { summary: BenchmarkSummary }) {
  const stages = summary.stages.map((s) => s.stage);
  return (
    <Table aria-label="Results per task">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Task</TableHead>
          <TableHead className="text-right">Difficulty</TableHead>
          <TableHead>Plant</TableHead>
          {summary.repeats > 1 ? <TableHead className="text-right">Repeat</TableHead> : null}
          {stages.map((s) => (
            <TableHead key={s}>{STAGE_WORDS[s].name}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.tasks.flatMap((task) => {
          const about = (
            <>
              <TableCell className="whitespace-normal">
                {task.title}
                <div className="font-mono text-code-sm text-fg-muted">{task.id}</div>
              </TableCell>
              <TableCell className="text-right font-mono">{task.level}</TableCell>
              <TableCell className="font-mono text-code-sm">{task.plant}</TableCell>
            </>
          );
          if (!task.results.length) {
            return (
              <TableRow key={task.id} data-task={task.id} className="align-top">
                {about}
                {summary.repeats > 1 ? <TableCell /> : null}
                <TableCell colSpan={stages.length} className="text-fg-muted">
                  Every repeat was dropped
                </TableCell>
              </TableRow>
            );
          }
          return task.results.map((r) => (
            <TableRow key={`${task.id}#${r.repeat}`} data-task={task.id} className="align-top">
              {about}
              {summary.repeats > 1 ? (
                <TableCell className="text-right font-mono">{r.repeat}</TableCell>
              ) : null}
              {stages.map((s) => (
                <TableCell key={s} className="text-body-sm">
                  <PartResult name="Held out" part={r.stages[s].held_out} />
                  <PartResult name="Visible" part={r.stages[s].visible} />
                </TableCell>
              ))}
            </TableRow>
          ));
        })}
      </TableBody>
    </Table>
  );
}

function PartResult({ name, part }: { name: string; part: BenchmarkPart }) {
  const Icon = part.passed ? CheckIcon : XIcon;
  return (
    <div className="flex items-center gap-1">
      <Icon
        aria-hidden="true"
        className={
          part.passed ? "size-3.5 shrink-0 text-success-text" : "size-3.5 shrink-0 text-danger-text"
        }
      />
      <span title={part.failed_checks.join(", ") || undefined}>
        <span className="text-fg-muted">{name}:</span>{" "}
        {part.passed ? "passed" : part.reason ? REASON_WORDS[part.reason].toLowerCase() : "failed"}
        {part.failed_checks.length ? (
          <span className="font-mono text-code-sm"> {part.failed_checks.join(" ")}</span>
        ) : null}
      </span>
    </div>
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

/** How it was measured and what it does not say (docs/specs/benchmark.md §3 to §8). */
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
