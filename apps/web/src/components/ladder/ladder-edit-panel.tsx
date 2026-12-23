"use client";

import type { LadderModel, LadderRung } from "@aiplc/ts-contracts";
import { LoaderCircleIcon, SaveIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  MAX_COMMENT,
  parseCount,
  parseTime,
  rungsWithTime,
  setComment,
  setContact,
  setPreset,
  setTime,
  timeText,
  type LadderFault,
} from "./ladder-edit";
import {
  findElement,
  isTimer,
  namedTimes,
  timeOf,
  type LadderSelection,
  type RungElement,
} from "./ladder-model";

export interface LadderEditPanelProps {
  model: LadderModel;
  selection: LadderSelection | null;
  /** Why nothing can be edited now; null when it can. */
  disabledReason: string | null;
  onEdit: (model: LadderModel) => void;
  /** How many elements differ from the saved ladder. */
  edits: number;
  check: "ok" | "checking" | "failed";
  onRetryCheck: () => void;
  faults: readonly LadderFault[];
  onDiscard: () => void;
  onSave: () => void;
  saving: boolean;
}

/** One row: the control of the selected element, and what is not saved yet (design spec §15.6). */
export function LadderEditPanel(props: LadderEditPanelProps) {
  const { model, selection, disabledReason, edits, check, faults } = props;
  const rung = model.rungs.find((r) => r.id === selection?.rung) ?? null;
  const element = rung && selection?.path ? findElement(rung, selection.path) : null;
  return (
    <section
      data-slot="ladder-edit-panel"
      aria-label="Edit the ladder"
      className="shrink-0 border-t border-border bg-panel"
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
        {disabledReason ? (
          <p className="text-body-sm text-fg-muted">{disabledReason}</p>
        ) : rung && selection ? (
          <fieldset disabled={props.saving} className="contents">
            <Control
              // A new element, or a preset set back by Discard, starts its field again.
              key={`${rung.id}|${selection.path}|${fieldValue(model, rung, element)}`}
              rung={rung}
              element={element}
              path={selection.path}
              model={model}
              onEdit={props.onEdit}
            />
          </fieldset>
        ) : (
          <p className="text-body-sm text-fg-muted">
            Select a contact, a timer, a counter or a rung&apos;s comment to edit it.
          </p>
        )}
        {edits ? (
          <div className="ml-auto flex items-center gap-2">
            <span role="status" className="text-body-sm text-fg-muted">
              {edits} {edits === 1 ? "edit" : "edits"} not saved
              {check === "checking" ? " · checking…" : ""}
            </span>
            <Button size="sm" variant="ghost" onClick={props.onDiscard} disabled={props.saving}>
              <Undo2Icon aria-hidden="true" />
              Discard
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={props.onSave}
              disabled={props.saving || faults.length > 0}
            >
              {props.saving ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <SaveIcon aria-hidden="true" />
              )}
              Save version
            </Button>
          </div>
        ) : null}
      </div>
      {check === "failed" ? (
        <p role="alert" className="flex items-center gap-2 px-2 pb-1 text-body-sm">
          <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0 text-warning-text" />
          Could not check this edit.
          <Button size="xs" variant="ghost" onClick={props.onRetryCheck}>
            Retry
          </Button>
        </p>
      ) : null}
      {faults.length ? (
        <ul role="alert" className="flex flex-col gap-0.5 px-2 pb-1.5 text-body-sm">
          {faults.map((fault, i) => (
            <li key={i} className="flex gap-2 text-danger-text">
              <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {fault.rung ? <span className="font-mono">{fault.rung}: </span> : null}
                {fault.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function fieldValue(model: LadderModel, rung: LadderRung, element: RungElement | null): string {
  if (!element) return rung.comment;
  const time = timeOf(element);
  if (time) return `${time} ${namedTimes(model).get(time)}`;
  if (element.kind !== "block") return "";
  return String(isTimer(element.item) ? element.item.preset_ms : element.item.preset);
}

function Control({
  rung,
  element,
  path,
  model,
  onEdit,
}: {
  rung: LadderRung;
  element: RungElement | null;
  path: string;
  model: LadderModel;
  onEdit: (model: LadderModel) => void;
}) {
  if (!element) {
    return (
      <TextField
        label="Comment"
        name={rung.id}
        initial={rung.comment}
        className="w-96 max-w-full"
        maxLength={MAX_COMMENT}
        parse={(text) => (text.trim() ? { comment: text.trim() } : "Say what the rung is for.")}
        onCommit={({ comment }) => onEdit(setComment(model, rung.id, comment))}
      />
    );
  }
  const time = timeOf(element);
  if (time) {
    const ms = namedTimes(model).get(time);
    const others = rungsWithTime(model, time).filter((id) => id !== rung.id);
    return (
      <>
        <TextField
          label="Time"
          name={time}
          initial={ms === undefined ? "" : timeText(ms)}
          className="w-24 font-mono"
          parse={parseTime}
          onCommit={(value) => onEdit(setTime(model, time, value))}
        />
        {others.length ? (
          <p className="text-body-sm text-fg-muted">
            Also changes <span className="font-mono">{others.join(", ")}</span>.
          </p>
        ) : null}
      </>
    );
  }
  if (element.kind === "block") {
    const { item } = element;
    const timer = isTimer(item);
    return (
      <TextField
        label="Preset"
        name={item.name}
        initial={timer ? timeText(Number(item.preset_ms)) : String(item.preset)}
        className="w-24 font-mono"
        parse={timer ? parseTime : parseCount}
        onCommit={(value) => onEdit(setPreset(model, rung.id, value))}
      />
    );
  }
  if (element.kind === "logic" && (element.item.type === "no" || element.item.type === "nc")) {
    const { type, tag } = element.item;
    return (
      <Labelled label="Contact" name={tag}>
        <div
          role="group"
          aria-label={`Contact type of ${tag}`}
          className="flex shrink-0 items-center rounded-sm border border-border bg-sunken p-0.5"
        >
          {(
            [
              ["no", "NO", "Normally open: passes when on"],
              ["nc", "NC", "Normally closed: passes when off"],
            ] as const
          ).map(([value, label, title]) => (
            <button
              key={value}
              type="button"
              title={title}
              aria-label={`${label}, ${title.toLowerCase()}`}
              aria-pressed={type === value}
              onClick={() => onEdit(setContact(model, rung.id, path, value))}
              className={cn(
                "h-6 rounded-sm border border-transparent px-2 font-mono text-code-sm text-fg-muted hover:text-fg",
                type === value && "border-border bg-panel text-fg",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </Labelled>
    );
  }
  return (
    <p className="text-body-sm text-fg-muted">Ask the agent, or edit the ST, to change this.</p>
  );
}

function Labelled({
  label,
  name,
  htmlFor,
  children,
}: {
  label: string;
  name: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  const Tag = htmlFor ? "label" : "span";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Tag htmlFor={htmlFor} className="shrink-0 text-label-md">
        {label} <span className="font-mono text-code-sm font-normal text-fg-muted">{name}</span>
      </Tag>
      {children}
    </div>
  );
}

/** A field that commits on Enter and on leaving it, and says why a value is refused. */
function TextField<T extends number | { comment: string }>({
  label,
  name,
  initial,
  className,
  maxLength,
  parse,
  onCommit,
}: {
  label: string;
  name: string;
  initial: string;
  className?: string;
  maxLength?: number;
  /** The value, or the reason the text is not one. */
  parse: (text: string) => T | string;
  onCommit: (value: T) => void;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const commit = () => {
    if (text === initial) return setProblem(null);
    const value = parse(text);
    if (typeof value === "string") return setProblem(value);
    setProblem(null);
    onCommit(value);
  };
  return (
    <>
      <Labelled label={label} name={name} htmlFor={id}>
        <Input
          id={id}
          value={text}
          maxLength={maxLength}
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") {
              setText(initial);
              setProblem(null);
            }
          }}
          className={cn("h-7", className)}
        />
      </Labelled>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-body-sm text-danger-text">
          {problem}
        </p>
      ) : null}
    </>
  );
}
