import type { BenchmarkPart, BenchmarkSummary } from "@aiplc/ts-contracts";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { STAGES } from "./metrics";
import { dropWords, preciseUsd, REASON_WORDS, STAGE_WORDS } from "./words";

const methods = {
  specification: "Specification checks",
  composed_plant: "Composed plant",
  reference_plant: "Reference plant",
};

export function TaskTable({ summary }: { summary: BenchmarkSummary }) {
  return (
    <Table aria-label="Results per task">
      <TableHeader>
        <TableRow>
          <TableHead>Task</TableHead>
          <TableHead className="text-right">Difficulty</TableHead>
          <TableHead>Verification method</TableHead>
          <TableHead>Plant</TableHead>
          <TableHead className="text-right">Scored</TableHead>
          <TableHead className="text-right">Held out after repair</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {summary.tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            repeats={summary.repeats}
            dropped={summary.dropped.filter((d) => d.task === task.id)}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function TaskRow({
  task,
  repeats,
  dropped,
}: {
  task: BenchmarkSummary["tasks"][number];
  repeats: number;
  dropped: BenchmarkSummary["dropped"];
}) {
  const [expanded, setExpanded] = useState(false);
  const Icon = expanded ? ChevronDownIcon : ChevronRightIcon;
  const scored = task.results.length;
  const passed = task.results.filter((r) => r.stages.repaired.held_out.passed).length;
  return (
    <>
      <TableRow data-task={task.id}>
        <TableCell>
          <Button
            variant="ghost"
            className="h-auto min-h-8 justify-start text-left whitespace-normal"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <Icon aria-hidden="true" />
            <span>
              {task.title}
              <span className="block font-mono text-code-sm text-fg-muted">{task.id}</span>
            </span>
          </Button>
        </TableCell>
        <TableCell className="text-right font-mono">{task.level}</TableCell>
        <TableCell>{methods[task.verification_method]}</TableCell>
        <TableCell className="font-mono">{task.plant}</TableCell>
        <TableCell className="text-right font-mono">
          {scored} of {repeats}
        </TableCell>
        <TableCell className="text-right">
          {scored ? `${passed} of ${scored}` : "Every repeat was dropped"}
        </TableCell>
      </TableRow>
      {expanded ? (
        <TableRow className="bg-sunken hover:bg-sunken">
          <TableCell colSpan={6} className="whitespace-normal">
            <div className="flex flex-col gap-3 p-2">
              {task.results.map((r) => (
                <section key={r.repeat} aria-label={`${task.id} repeat ${r.repeat}`}>
                  <p className="mb-2 text-body-sm">
                    <strong>Repeat {r.repeat}</strong> · {r.agent.rounds} rounds · {r.agent.calls}{" "}
                    calls · {r.agent.seconds} s · Agent {preciseUsd(r.agent.cost_usd)} · Baseline{" "}
                    {preciseUsd(r.baseline.cost_usd)}
                    {r.agent.limit_reached ? (
                      <strong className="text-warning-text"> · Time limit reached</strong>
                    ) : null}
                  </p>
                  <Table
                    aria-label={`Outcomes for ${task.id} repeat ${r.repeat}`}
                    className="bg-panel"
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead>Stage</TableHead>
                        <TableHead>Held out</TableHead>
                        <TableHead>Visible</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {STAGES.map((s) => (
                        <TableRow key={s}>
                          <TableCell>{STAGE_WORDS[s].name}</TableCell>
                          <PartResult part={r.stages[s].held_out} />
                          <PartResult part={r.stages[s].visible} />
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </section>
              ))}
              {dropped.map((d) => (
                <p key={d.repeat}>
                  Repeat {d.repeat} dropped · {dropWords(d.reason)}
                </p>
              ))}
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function PartResult({ part }: { part: BenchmarkPart }) {
  const Icon = part.passed ? CheckIcon : XIcon;
  return (
    <TableCell className="whitespace-normal">
      <div className="flex items-center gap-1">
        <Icon
          aria-hidden="true"
          className={
            part.passed
              ? "size-3.5 shrink-0 text-success-text"
              : "size-3.5 shrink-0 text-danger-text"
          }
        />
        <span>
          {part.passed ? "Passed" : part.reason ? REASON_WORDS[part.reason] : "Failed"}
          {part.failed_checks.length ? (
            <span className="font-mono"> {part.failed_checks.join(", ")}</span>
          ) : null}
          {part.fault_scenarios ? (
            <span className="text-fg-muted">
              {" "}
              · Faults passed {part.fault_scenarios_passed} of {part.fault_scenarios}
            </span>
          ) : null}
        </span>
      </div>
    </TableCell>
  );
}
