"use client";

import type { AppliedSafetyRule, AssertionResult, IoPoint, Scenario } from "@aiplc/ts-contracts";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  LockIcon,
  OctagonXIcon,
  PlayIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { TagChip } from "@/components/domain/tag-chip";
import {
  activeFaultIds,
  faultTarget,
  startText,
  type PlantModel,
} from "@/components/plant/plant-model";
import { formatSeconds, formatValue } from "@/components/trace/trace-math";
import type { TraceSnapshot } from "@/components/trace/trace-store";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { ruleOutcome } from "./format";

const TABLE_NAMES: Record<IoPoint["table"], [string, number]> = {
  discrete_inputs: ["Discrete input", 2],
  coils: ["Coil", 15],
  input_registers: ["Input register", 4],
  holding_registers: ["Holding register", 16],
};

/** What an I/O point is for, in words (design spec §11.6). */
export function ioRole(point: IoPoint, plant: PlantModel): string {
  if (point.role === "estop")
    return `E-stop, normally ${point.active === "low" ? "closed" : "open"}`;
  if (point.class) return point.class;
  if (point.direction === "output") return "";
  const bound = plant.spec.components.some(
    (c) => "bind" in c && Object.values(c.bind).includes(point.tag),
  );
  if (bound) return "plant";
  return point.active === "low" ? "operator, normally closed" : "operator";
}

/**
 * The I/O map with every value at the cursor: the text equivalent of the plant and the trace.
 * Cells never wrap; the description truncates first, with its full text on hover.
 */
export function IoMapTable({
  plant,
  snapshot,
  cursorIndex,
}: {
  plant: PlantModel;
  snapshot: TraceSnapshot;
  cursorIndex: number;
}) {
  const ms = snapshot.t[cursorIndex] ?? 0;
  const active = activeFaultIds(snapshot.events, ms);
  const faulted = new Set(
    active.map((id) => {
      const f = plant.faults.get(id);
      return f ? faultTarget(f, plant) : null;
    }),
  );
  const loaded = snapshot.t.length > 0;

  return (
    <Table aria-label="I/O map">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Tag</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Direction</TableHead>
          <TableHead>Modbus</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Scale</TableHead>
          <TableHead className="w-full">Description</TableHead>
          <TableHead className="text-right">
            {loaded ? `At ${formatSeconds(ms)} s` : "Value"}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {plant.spec.io.map((p) => {
          const signal = snapshot.byName.get(p.tag);
          const value = signal?.values[cursorIndex];
          const on = p.type === "BOOL" && p.direction === "output" && Boolean(value);
          const fault = faulted.has(p.tag);
          const [table, fc] = TABLE_NAMES[p.table];
          return (
            <TableRow
              key={p.tag}
              data-tag={p.tag}
              data-faulted={fault || undefined}
              className={cn(fault && "shadow-[inset_3px_0_0_var(--warning)]")}
            >
              <TableCell>
                <TagChip tag={p.tag} address={p.iec_location} energised={on} />
              </TableCell>
              <TableCell className="font-mono">{p.type}</TableCell>
              <TableCell>{p.direction}</TableCell>
              <TableCell className="text-body-sm">
                {table} {p.address} <span className="text-fg-muted">FC {fc}</span>
              </TableCell>
              <TableCell>{ioRole(p, plant)}</TableCell>
              <TableCell className="text-body-sm">
                {p.scale ? (
                  <>
                    <span className="font-mono">
                      {p.scale.raw_min}–{p.scale.raw_max}
                    </span>{" "}
                    → {p.scale.eng_min}–{p.scale.eng_max} {p.unit}
                  </>
                ) : (
                  (p.unit ?? "—")
                )}
              </TableCell>
              {/* Takes the space left over and truncates first; the full text is on hover. */}
              <TableCell className="max-w-0 truncate text-body-sm" title={p.description}>
                {p.description}
              </TableCell>
              <TableCell
                className={cn("text-right font-mono", on && "font-semibold text-energised-text")}
              >
                {signal ? formatValue(signal, value, plant) : "—"}
                {fault ? (
                  <Badge variant="warning" className="ml-1.5 align-middle">
                    <TriangleAlertIcon aria-hidden="true" />
                    FAULT INJECTED
                  </Badge>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function actionText(a: Scenario["actions"][number]): string {
  if ("press" in a) return `${a.at_s.toFixed(1)} s press ${a.press} ${a.hold_s} s`;
  return `${a.at_s.toFixed(1)} s set ${a.set} = ${String(a.value)}`;
}

/** Scenarios (with Play) and the faults they inject. */
export function ScenariosTab({
  plant,
  scenario,
  onPlay,
}: {
  plant: PlantModel;
  scenario: string;
  onPlay: (id: string) => void;
}) {
  const { scenarios, faults } = plant.spec;
  return (
    <div className="flex flex-col gap-3">
      <Table aria-label="Scenarios">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-40">Scenario</TableHead>
            <TableHead>What happens</TableHead>
            <TableHead className="w-18 text-right">Length</TableHead>
            <TableHead className="w-48">Faults</TableHead>
            <TableHead className="w-60">Operator actions</TableHead>
            <TableHead className="w-20" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {scenarios.map((s) => {
            const current = s.id === scenario;
            const start = startText(s);
            return (
              <TableRow
                key={s.id}
                data-scenario={s.id}
                aria-current={current || undefined}
                className={cn("align-top", current && "bg-sunken/60")}
              >
                <TableCell className="font-mono">{s.id}</TableCell>
                <TableCell className="whitespace-normal">
                  {s.description}
                  {start ? (
                    <div className="text-body-sm text-fg-muted">
                      Starts with <span className="font-mono">{start}</span>
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="text-right font-mono">{s.duration_s.toFixed(0)} s</TableCell>
                <TableCell>
                  {s.faults.length ? (
                    <span className="flex flex-wrap gap-1">
                      {s.faults.map((f) => (
                        <Badge key={f} variant="warning" className="font-mono">
                          <TriangleAlertIcon aria-hidden="true" />
                          {f}
                        </Badge>
                      ))}
                    </span>
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </TableCell>
                <TableCell className="font-mono text-code-sm">
                  {s.actions.map((a) => (
                    <div key={`${a.at_s}-${"press" in a ? a.press : a.set}`}>{actionText(a)}</div>
                  ))}
                </TableCell>
                <TableCell>
                  {current ? (
                    <span className="text-body-sm text-fg-muted">Playing</span>
                  ) : (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => onPlay(s.id)}
                      aria-label={`Play ${s.id}`}
                    >
                      <PlayIcon aria-hidden="true" />
                      Play
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Table aria-label="Faults">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-40">Fault</TableHead>
            <TableHead className="w-32">Type</TableHead>
            <TableHead className="w-24">Target</TableHead>
            <TableHead>Effect</TableHead>
            <TableHead className="w-36">When</TableHead>
            <TableHead className="w-44">Used in</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {faults.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="text-fg-muted">
                This plant defines no faults.
              </TableCell>
            </TableRow>
          ) : (
            faults.map((f) => (
              <TableRow key={f.id} className="align-top">
                <TableCell className="font-mono">{f.id}</TableCell>
                <TableCell className="font-mono text-code-sm">{f.type}</TableCell>
                <TableCell className="font-mono">{faultTarget(f, plant) ?? "—"}</TableCell>
                <TableCell className="whitespace-normal">{f.description}</TableCell>
                <TableCell className="text-body-sm">
                  {f.type === "estop"
                    ? `from ${f.at_s} s for ${f.duration_s} s`
                    : f.at_s
                      ? `from ${f.at_s} s`
                      : "whole run"}
                </TableCell>
                <TableCell className="font-mono text-code-sm whitespace-normal">
                  {scenarios
                    .filter((s) => s.faults.includes(f.id))
                    .map((s) => s.id)
                    .join(", ") || "—"}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

/** Badge for a rule's outcome in the selected scenario (design spec §11.6). */
export function RuleBadge({ result }: { result: AssertionResult | undefined }) {
  switch (ruleOutcome(result)) {
    case "failed":
      return (
        <Badge variant="danger">
          <OctagonXIcon aria-hidden="true" />
          Failed
        </Badge>
      );
    case "passed":
      return (
        <Badge variant="success">
          <CircleCheckIcon aria-hidden="true" />
          Passed
        </Badge>
      );
    case "not_triggered":
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="outline" tabIndex={0}>
              <CircleDashedIcon aria-hidden="true" />
              Not triggered
              <span className="sr-only">
                : the rule&apos;s trigger never happened in this scenario, so it was not exercised
              </span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            The rule&apos;s trigger never happened in this scenario, so it was not exercised.
          </TooltipContent>
        </Tooltip>
      );
    case "not_in_scenario":
      return (
        <Badge variant="neutral">
          <CircleIcon aria-hidden="true" />
          Not in this scenario
        </Badge>
      );
  }
}

/** Plant assertions, then the fixed safety rules with their expression for this scenario. */
export function AssertionsTab({
  plant,
  safetyRules,
  snapshot,
  scenario,
}: {
  plant: PlantModel;
  safetyRules: readonly AppliedSafetyRule[];
  snapshot: TraceSnapshot;
  scenario: string;
}) {
  const results = new Map(snapshot.assertions.map((a) => [a.id, a]));
  const loaded = snapshot.t.length > 0;
  const result = (id: string) => (loaded ? results.get(id) : undefined);
  const checks = (id: string) => {
    const r = result(id);
    return r ? String(r.checks) : "—";
  };
  const expr = (text: string) => (
    <TableCell className="max-w-0 truncate font-mono text-code-sm text-fg-muted" title={text}>
      {text}
    </TableCell>
  );

  return (
    <div>
      <Table aria-label="Assertions" className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-30">ID</TableHead>
            <TableHead className="w-[32%]">Rule</TableHead>
            <TableHead>Expression</TableHead>
            <TableHead className="w-32">Scenarios</TableHead>
            <TableHead className="w-44">
              In <span className="font-mono">{scenario}</span>
            </TableHead>
            <TableHead className="w-20 text-right">Checks</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plant.spec.assertions.map((a) => (
            <TableRow key={a.id} data-rule={a.id}>
              <TableCell className="font-mono">{a.id}</TableCell>
              <TableCell className="truncate" title={a.text}>
                {a.text}
              </TableCell>
              {expr(a.expression)}
              <TableCell className="truncate font-mono text-code-sm">
                {a.scenarios?.length ? (
                  a.scenarios.join(", ")
                ) : (
                  <span className="font-sans">all</span>
                )}
              </TableCell>
              <TableCell>
                {loaded ? (
                  <RuleBadge result={result(a.id)} />
                ) : (
                  <span className="text-fg-muted">—</span>
                )}
              </TableCell>
              <TableCell className="text-right font-mono">{checks(a.id)}</TableCell>
            </TableRow>
          ))}
          <TableRow className="bg-sunken hover:bg-sunken">
            <TableHead colSpan={6} scope="colgroup" className="text-fg">
              <span className="flex items-center gap-1.5">
                <LockIcon aria-hidden="true" className="size-3" />
                Fixed safety rules
                <Badge variant="neutral" className="font-normal">
                  Applied to every run · cannot be edited or removed
                </Badge>
              </span>
            </TableHead>
          </TableRow>
          {safetyRules.map((r) => {
            const e = r.expressions.find((x) => x.scenario === scenario);
            return (
              <TableRow key={r.id} data-rule={r.id} data-fixed="true">
                <TableCell className="font-mono">
                  <span className="flex items-center gap-1">
                    <LockIcon aria-label="Fixed" className="size-3" />
                    {r.id}
                  </span>
                </TableCell>
                <TableCell className="truncate" title={r.text}>
                  {r.text}
                </TableCell>
                {expr(e?.expression ?? "—")}
                <TableCell>all</TableCell>
                <TableCell>
                  {loaded ? (
                    <RuleBadge result={result(r.id)} />
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono">{checks(r.id)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {plant.spec.interlocks.length ? (
        <p className="px-2 py-2 text-body-sm text-fg-muted">
          Interlocks:{" "}
          {plant.spec.interlocks.map((i, n) => (
            <span key={i.outputs.join("-")}>
              {n ? "; " : ""}
              <span className="font-mono">{i.outputs.join(" · ")}</span> — {i.reason}
            </span>
          ))}
          . Checked by <span className="font-mono">SR-INTERLOCK-n</span>.
        </p>
      ) : null}
    </div>
  );
}
