"use client";

import type { IoSpec } from "@aiplc/ts-contracts";
import { LockIcon, OctagonXIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { createContext, use, useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

import {
  iecAddress,
  newPoint,
  nextAssertionId,
  parseAddress,
  renameTag,
  type SpecPoint,
  type SpecProblem,
  type TextList,
} from "./spec-model";

export interface SpecEditorProps {
  spec: IoSpec;
  /** A confirmed version, an archived project, or the agent is preparing a new draft. */
  readOnly: boolean;
  /** The chosen plant's name: its I/O and interlocks are fixed. Null: no plant. */
  plantName: string | null;
  problems: readonly SpecProblem[];
  onEdit: (change: (spec: IoSpec) => IoSpec) => void;
}

const Problems = createContext<readonly SpecProblem[]>([]);

/** The ids of the spec's groups, for the left pane's links. */
export const specSectionId = (name: string) => `spec-${name}`;

/**
 * The spec as tables and lists, edited in place (design spec §14.3). Every cell is an input
 * reached by Tab, with its problem written under it.
 */
export function SpecEditor({ spec, readOnly, plantName, problems, onEdit }: SpecEditorProps) {
  const pinned = plantName !== null;
  const ioReadOnly = readOnly || pinned;
  const outputs = spec.io.filter((p) => p.direction === "output").map((p) => p.tag);
  const from = pinned ? `From ${plantName}` : null;
  const setList = (list: TextList, change: (items: string[]) => string[]) =>
    onEdit((s) => ({ ...s, [list]: change(s[list]) }));

  return (
    <Problems value={problems}>
      <div className="flex flex-col gap-5 p-3">
        {spec.open_questions.length ? (
          <Section
            name="questions"
            title="Open questions"
            count={spec.open_questions.length}
            note={
              readOnly
                ? undefined
                : "Answer them in the Agent pane. Remove one only if it does not matter for the program."
            }
          >
            <ul className="flex flex-col gap-1">
              {spec.open_questions.map((question, i) => (
                <li key={i} className="flex items-start gap-2 text-body-md">
                  <span className="min-w-0 flex-1">{question}</span>
                  {readOnly ? null : (
                    <Remove
                      name={`question ${i + 1}`}
                      onClick={() => setList("open_questions", (q) => q.filter((_, n) => n !== i))}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {(["input", "output"] as const).map((direction) => (
          <Section
            key={direction}
            name={`${direction}s`}
            title={direction === "input" ? "Inputs" : "Outputs"}
            count={spec.io.filter((p) => p.direction === direction).length}
            source={from}
          >
            {direction === "input" ? <ProblemText path="io" /> : null}
            <IoTable spec={spec} direction={direction} readOnly={ioReadOnly} onEdit={onEdit} />
            {ioReadOnly ? null : (
              <Add
                disabled={spec.io.length >= 192}
                onClick={() => onEdit((s) => ({ ...s, io: [...s.io, newPoint(s, direction)] }))}
              >
                Add {direction}
              </Add>
            )}
          </Section>
        ))}

        <TextSection
          list="steps"
          title="Sequence"
          item="step"
          spec={spec}
          readOnly={readOnly}
          onChange={setList}
          ordered
        />
        <TextSection
          list="timers"
          title="Timers"
          item="timer"
          spec={spec}
          readOnly={readOnly}
          onChange={setList}
        />

        <Section
          name="interlocks"
          title="Interlocks"
          count={spec.interlocks.length}
          source={from}
          note="Two outputs that must never be on together."
        >
          {spec.interlocks.length ? (
            <ul className="flex flex-col gap-2">
              {spec.interlocks.map((interlock, i) => {
                const set = (change: Partial<typeof interlock>) =>
                  onEdit((s) => ({
                    ...s,
                    interlocks: s.interlocks.map((row, n) =>
                      n === i ? { ...row, ...change } : row,
                    ),
                  }));
                return (
                  <li key={i} className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {[0, 1].map((side) => (
                        <TagSelect
                          key={side}
                          label={`Interlock ${i + 1}, output ${side + 1}`}
                          value={interlock.outputs[side] ?? ""}
                          options={outputs}
                          readOnly={ioReadOnly}
                          onChange={(tag) =>
                            set({
                              outputs: interlock.outputs.map((o, n) => (n === side ? tag : o)),
                            })
                          }
                        />
                      ))}
                      <Cell
                        path={`interlocks.${i}.reason`}
                        label={`Interlock ${i + 1}, reason`}
                        value={interlock.reason}
                        readOnly={ioReadOnly}
                        onChange={(reason) => set({ reason })}
                        className="min-w-48 flex-1"
                      />
                      {ioReadOnly ? null : (
                        <Remove
                          name={`interlock ${i + 1}`}
                          onClick={() =>
                            onEdit((s) => ({
                              ...s,
                              interlocks: s.interlocks.filter((_, n) => n !== i),
                            }))
                          }
                        />
                      )}
                    </div>
                    <ProblemText path={`interlocks.${i}.outputs`} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <None />
          )}
          {ioReadOnly ? null : (
            <Add
              disabled={outputs.length < 2 || spec.interlocks.length >= 16}
              title={outputs.length < 2 ? "Needs two outputs" : undefined}
              onClick={() =>
                onEdit((s) => ({
                  ...s,
                  interlocks: [
                    ...s.interlocks,
                    { outputs: [outputs[0]!, outputs[1]!], reason: "" },
                  ],
                }))
              }
            >
              Add interlock
            </Add>
          )}
        </Section>

        <TextSection
          list="assumptions"
          title="Assumptions"
          item="assumption"
          spec={spec}
          readOnly={readOnly}
          onChange={setList}
        />

        <Section
          name="checks"
          title="Checks"
          count={spec.assertions.length}
          note={
            pinned
              ? `A run against ${plantName} judges that plant's own checks and faults, not these. The fixed safety rules always apply.`
              : "What the program is judged on, with the fixed safety rules."
          }
        >
          <ProblemText path="assertions" />
          <ul className="flex flex-col gap-2">
            {spec.assertions.map((assertion, i) => {
              const set = (change: Partial<typeof assertion>) =>
                onEdit((s) => ({
                  ...s,
                  assertions: s.assertions.map((row, n) => (n === i ? { ...row, ...change } : row)),
                }));
              return (
                <li key={i} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] gap-x-2 gap-y-1">
                  <Cell
                    path={`assertions.${i}.id`}
                    label={`Check ${i + 1}, ID`}
                    value={assertion.id}
                    readOnly={readOnly}
                    onChange={(id) => set({ id: id.toUpperCase() })}
                    mono
                  />
                  <Cell
                    path={`assertions.${i}.text`}
                    label={`${assertion.id}, rule`}
                    value={assertion.text}
                    readOnly={readOnly}
                    onChange={(text) => set({ text })}
                  />
                  {readOnly ? (
                    <span />
                  ) : (
                    <Remove
                      name={assertion.id}
                      onClick={() =>
                        onEdit((s) => ({
                          ...s,
                          assertions: s.assertions.filter((_, n) => n !== i),
                        }))
                      }
                    />
                  )}
                  <Cell
                    path={`assertions.${i}.expression`}
                    label={`${assertion.id}, expression`}
                    value={assertion.expression}
                    readOnly={readOnly}
                    onChange={(expression) => set({ expression })}
                    mono
                    multiline
                    className="col-start-2"
                  />
                </li>
              );
            })}
          </ul>
          {readOnly ? null : (
            <Add
              disabled={spec.assertions.length >= 64}
              onClick={() =>
                onEdit((s) => ({
                  ...s,
                  assertions: [
                    ...s.assertions,
                    { id: nextAssertionId(s), text: "", expression: "" },
                  ],
                }))
              }
            >
              Add check
            </Add>
          )}
        </Section>

        <Section
          name="scenarios"
          title="Scripted scenarios"
          count={spec.scenarios.length}
          note={`${readOnly ? "" : "Ask the agent to change these. "}Each emergency stop is also pressed in a scenario of its own.`}
        >
          <ul className="flex flex-col gap-2">
            {spec.scenarios.map((scenario, i) => (
              <li key={i} className="flex flex-col gap-0.5 text-body-md">
                <p>
                  <span className="font-mono text-code-md font-semibold">{scenario.id}</span>{" "}
                  <span className="text-fg-muted">{scenario.duration_s} s</span> ·{" "}
                  {scenario.description}
                </p>
                <p className="font-mono text-code-sm text-fg-muted">
                  {(scenario.actions ?? [])
                    .map((a) =>
                      "press" in a
                        ? `${a.at_s} s press ${a.press}${a.hold_s ? ` for ${a.hold_s} s` : ""}`
                        : `${a.at_s} s ${a.set} = ${String(a.value)}`,
                    )
                    .join(" · ") || "No operator actions"}
                </p>
                <ProblemText path={`scenarios.${i}`} />
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </Problems>
  );
}

function Section({
  name,
  title,
  count,
  source,
  note,
  children,
}: {
  name: string;
  title: string;
  count: number;
  /** "From Tank fill and drain": why the group is read-only. */
  source?: string | null;
  note?: string;
  children: ReactNode;
}) {
  const id = specSectionId(name);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline gap-2 border-b border-border pb-1">
        <h3 id={id} tabIndex={-1} className="scroll-mt-3 text-title-sm">
          {title}{" "}
          <span className="ml-1 rounded-xs bg-sunken px-1 font-mono text-code-sm font-normal text-fg-muted">
            {count}
          </span>
        </h3>
        {source ? (
          <span className="inline-flex items-center gap-1 text-body-sm text-fg-muted">
            <LockIcon aria-hidden="true" className="size-3" />
            {source}
          </span>
        ) : null}
      </div>
      {note ? <p className="text-body-sm text-fg-muted">{note}</p> : null}
      {children}
    </section>
  );
}

function None() {
  return <p className="text-body-md text-fg-muted">None</p>;
}

function useProblem(path: string): string | null {
  const found = use(Problems).filter((p) => p.path === path);
  return found.length ? found.map((p) => p.message).join(" ") : null;
}

function ProblemText({ path, id }: { path: string; id?: string }) {
  const problem = useProblem(path);
  if (!problem) return null;
  return (
    <p id={id} data-problem={path} className="flex items-start gap-1 text-body-sm text-danger-text">
      <OctagonXIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
      {problem}
    </p>
  );
}

const FIELD =
  "w-full min-w-0 rounded-sm border border-input bg-panel px-1.5 py-1 text-fg aria-invalid:border-danger-border";

/** One editable value with its problem under it; plain text while read-only. */
function Cell({
  path,
  label,
  value,
  readOnly,
  onChange,
  onBlur,
  mono,
  multiline,
  className,
}: {
  path: string;
  label: string;
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
  mono?: boolean;
  /** Long text: grows with its content, on one logical line. */
  multiline?: boolean;
  className?: string;
}) {
  const id = useId();
  const problem = useProblem(path);
  const font = mono ? "font-mono text-code-md" : "text-body-md";
  if (readOnly) {
    return (
      <div className={cn("min-w-0", className)}>
        <p className={cn("break-words", font)}>{value}</p>
        <ProblemText path={path} />
      </div>
    );
  }
  const shared = {
    "aria-label": label,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": problem ? id : undefined,
    value,
    onBlur,
    spellCheck: !mono,
  };
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      {multiline ? (
        <textarea
          {...shared}
          rows={1}
          className={cn(FIELD, font, "field-sizing-content resize-none")}
          onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, " "))}
        />
      ) : (
        <Input
          {...shared}
          className={cn("h-7 px-1.5", font)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <ProblemText path={path} id={id} />
    </div>
  );
}

function Add({
  children,
  ...props
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <div>
      <Button size="xs" variant="outline" {...props}>
        <PlusIcon aria-hidden="true" />
        {children}
      </Button>
    </div>
  );
}

function Remove({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={`Remove ${name}`}
      title={`Remove ${name}`}
      onClick={onClick}
    >
      <Trash2Icon aria-hidden="true" />
    </Button>
  );
}

function TagSelect({
  label,
  value,
  options,
  readOnly,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  readOnly: boolean;
  onChange: (tag: string) => void;
}) {
  if (readOnly) return <span className="font-mono text-code-md">{value}</span>;
  // A tag that is no longer an output stays visible; its problem is written under the row.
  const all = options.includes(value) || !value ? options : [value, ...options];
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className="min-w-28 font-mono text-code-md">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {all.map((tag) => (
          <SelectItem key={tag} value={tag} className="font-mono text-code-md">
            {tag}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const ITEM_LIMIT = 64;

function TextSection({
  list,
  title,
  item,
  spec,
  readOnly,
  onChange,
  ordered,
}: {
  list: Exclude<TextList, "open_questions">;
  title: string;
  item: string;
  spec: IoSpec;
  readOnly: boolean;
  onChange: (list: TextList, change: (items: string[]) => string[]) => void;
  ordered?: boolean;
}) {
  const items = spec[list];
  const Row = ordered ? "ol" : "ul";
  return (
    <Section name={list} title={title} count={items.length}>
      <ProblemText path={list} />
      {items.length ? (
        <Row className="flex flex-col gap-1">
          {items.map((text, i) => (
            <li key={i} className="flex items-start gap-2">
              {ordered ? (
                <span
                  aria-hidden="true"
                  className="w-5 shrink-0 pt-1 text-right font-mono text-code-md text-fg-muted"
                >
                  {i + 1}
                </span>
              ) : null}
              <Cell
                path={`${list}.${i}`}
                label={`${item[0]!.toUpperCase()}${item.slice(1)} ${i + 1}`}
                value={text}
                readOnly={readOnly}
                onChange={(value) =>
                  onChange(list, (rows) => rows.map((row, n) => (n === i ? value : row)))
                }
                multiline
                className={cn("flex-1", readOnly && ordered && "pt-1")}
              />
              {readOnly ? null : (
                <Remove
                  name={`${item} ${i + 1}`}
                  onClick={() => onChange(list, (rows) => rows.filter((_, n) => n !== i))}
                />
              )}
            </li>
          ))}
        </Row>
      ) : (
        <None />
      )}
      {readOnly ? null : (
        <Add
          disabled={items.length >= ITEM_LIMIT}
          onClick={() => onChange(list, (rows) => [...rows, ""])}
        >
          Add {item}
        </Add>
      )}
    </Section>
  );
}

const TYPE_WORDS = { BOOL: "Digital", INT: "Analog" } as const;

function IoTable({
  spec,
  direction,
  readOnly,
  onEdit,
}: {
  spec: IoSpec;
  direction: SpecPoint["direction"];
  readOnly: boolean;
  onEdit: SpecEditorProps["onEdit"];
}) {
  const rows = spec.io
    .map((point, i) => ({ point, i }))
    .filter((r) => r.point.direction === direction);
  if (!rows.length) return <None />;
  const set = (i: number, change: (point: SpecPoint) => SpecPoint) =>
    onEdit((s) => ({ ...s, io: s.io.map((p, n) => (n === i ? change(p) : p)) }));
  return (
    <Table aria-label={direction === "input" ? "Inputs" : "Outputs"} className="min-w-[36rem]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-40 px-1">Tag</TableHead>
          <TableHead className="w-24 px-1">Type</TableHead>
          <TableHead className="w-24 px-1">Address</TableHead>
          <TableHead className="px-1">Description</TableHead>
          <TableHead className="w-36 px-1">{direction === "input" ? "Role" : "Use"}</TableHead>
          {readOnly ? null : (
            <TableHead className="w-8 px-1">
              <span className="sr-only">Remove</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ point, i }) => (
          <TableRow key={i} className="align-top hover:bg-transparent">
            <TableCell className="px-1 py-1 whitespace-normal">
              <Cell
                path={`io.${i}.tag`}
                label={`Tag of ${iecAddress(point)}`}
                value={point.tag}
                readOnly={readOnly}
                onChange={(tag) => onEdit((s) => renameTag(s, i, tag.toUpperCase()))}
                mono
              />
            </TableCell>
            <TableCell className="px-1 py-1">
              {readOnly ? (
                <span className="text-body-md">{TYPE_WORDS[point.type]}</span>
              ) : (
                <Select
                  value={point.type}
                  onValueChange={(type) =>
                    onEdit((s) => ({
                      ...s,
                      io: s.io.map((p, n) => {
                        if (n !== i) return p;
                        // Role, use, unit and scale belong to one type only.
                        const { address } = newPoint(s, direction, type as SpecPoint["type"]);
                        const { tag, description } = p;
                        return { tag, description, direction, address, type: type as "BOOL" };
                      }),
                    }))
                  }
                >
                  <SelectTrigger size="sm" aria-label={`Type of ${point.tag}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOOL">Digital</SelectItem>
                    <SelectItem value="INT">Analog</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </TableCell>
            <TableCell className="px-1 py-1 whitespace-normal">
              <AddressCell
                key={`${point.type}:${readOnly}`}
                index={i}
                point={point}
                readOnly={readOnly}
                onChange={(address) => set(i, (p) => ({ ...p, address }))}
              />
            </TableCell>
            <TableCell className="px-1 py-1 whitespace-normal">
              <Cell
                path={`io.${i}.description`}
                label={`Description of ${point.tag}`}
                value={point.description}
                readOnly={readOnly}
                onChange={(description) => set(i, (p) => ({ ...p, description }))}
              />
            </TableCell>
            <TableCell className="px-1 py-1">
              <Role point={point} readOnly={readOnly} onChange={(change) => set(i, change)} />
            </TableCell>
            {readOnly ? null : (
              <TableCell className="px-1 py-1">
                <Remove
                  name={point.tag || `row ${i + 1}`}
                  onClick={() => onEdit((s) => ({ ...s, io: s.io.filter((_, n) => n !== i) }))}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The address as typed. Text that is not an address is kept on screen and stored as -1, so the
 * draft cannot be sent or confirmed on an address the engineer no longer sees.
 */
function AddressCell({
  index,
  point,
  readOnly,
  onChange,
}: {
  index: number;
  point: SpecPoint;
  readOnly: boolean;
  onChange: (address: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = point.address < 0 ? (typed ?? "") : (typed ?? iecAddress(point));
  return (
    <Cell
      path={`io.${index}.address`}
      label={`Address of ${point.tag}`}
      value={shown}
      readOnly={readOnly}
      onChange={(text) => {
        setTyped(text);
        onChange(parseAddress(text, point) ?? -1);
      }}
      onBlur={() => (point.address >= 0 ? setTyped(null) : undefined)}
      mono
    />
  );
}

/** E-stop and its polarity for inputs, drives or indicates for outputs, unit and scale. */
function Role({
  point,
  readOnly,
  onChange,
}: {
  point: SpecPoint;
  readOnly: boolean;
  onChange: (change: (point: SpecPoint) => SpecPoint) => void;
}) {
  if (point.type === "INT") {
    const { scale, unit } = point;
    return (
      <p className="text-body-sm whitespace-normal text-fg-muted">
        {scale
          ? `${scale.raw_min} to ${scale.raw_max} = ${scale.eng_min} to ${scale.eng_max}`
          : "Raw value"}
        {unit ? ` ${unit}` : ""}
      </p>
    );
  }
  const input = point.direction === "input";
  const value = input
    ? point.role === "estop"
      ? `estop-${point.active ?? "high"}` // left out reads as high, as in the simulator
      : "none"
    : (point.class ?? "actuator");
  const options: [string, string][] = input
    ? [
        ["none", "Normal"],
        ["estop-low", "E-stop, 0 pressed"],
        ["estop-high", "E-stop, 1 pressed"],
      ]
    : [
        ["actuator", "Drives"],
        ["indicator", "Indicates"],
      ];
  if (readOnly) {
    return <span className="text-body-md">{options.find(([v]) => v === value)?.[1]}</span>;
  }
  return (
    <Select
      value={value}
      onValueChange={(next) =>
        onChange((p) => {
          const { role: _role, active: _active, class: _class, ...rest } = p;
          if (!input) return next === "indicator" ? { ...rest, class: "indicator" } : rest;
          return next === "none"
            ? rest
            : { ...rest, role: "estop", active: next === "estop-high" ? "high" : "low" };
        })
      }
    >
      <SelectTrigger
        size="sm"
        aria-label={`${input ? "Role" : "Use"} of ${point.tag}`}
        className="w-full"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, words]) => (
          <SelectItem key={v} value={v}>
            {words}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
