"use client";

import type { LadderRung } from "@aiplc/ts-contracts";
import { OctagonAlert } from "lucide-react";
import { memo, useMemo } from "react";

import { cn } from "@/lib/utils";

import { LABEL_SIZE, layoutRung } from "./ladder-layout";
import type { ElementPath, NamedTimes } from "./ladder-model";
import { rungPower, type ReadValue } from "./ladder-power";
import {
  ElementSymbol,
  NOTE_BELOW,
  NOTE_BELOW_DEFAULT,
  TurnMark,
  WirePath,
} from "./ladder-symbols";
import { elementName, rungSentence, valueText } from "./ladder-words";

export interface RungViewProps {
  rung: LadderRung;
  index: number;
  /** Width there is, in CSS pixels at 100 %. */
  available: number;
  zoom: number;
  locations: ReadonlyMap<string, string>;
  /** The program's named process times. */
  times: NamedTimes;
  /** The recorded values, or null when there is no power flow to show. */
  read: ReadValue | null;
  /** The rung's recorded values as text: the rung is drawn again only when this changes. */
  valuesKey: string;
  /** The selected element, "" for the rung itself, null when another rung or nothing is selected. */
  selected: ElementPath | null;
  /** The element the arrow keys are on, null when they are in another rung. */
  current: ElementPath | null;
  /** Edited elements and problems, as text so that an unchanged rung is not drawn again. */
  edited: string;
  /** The rung holds an edit. The rung's own path is "", which a list of text cannot tell from none. */
  hasEdit: boolean;
  problems: string;
  /** Print shows every address and nothing that can be operated. */
  print: boolean;
  onPick: (rung: string, path: ElementPath) => void;
}

/** Lists are passed as text (see `RungViewProps`); paths and messages never hold a newline. */
export const joinList = (items: readonly string[]) => items.join("\n");
const splitList = (text: string) => (text ? text.split("\n") : []);

/** One rung: its header, its drawing between the rails, and its problems. */
export const RungView = memo(Rung, sameRung);

function Rung({
  rung,
  index,
  available,
  zoom,
  locations,
  times,
  read: recorded,
  selected,
  current,
  edited,
  hasEdit,
  problems,
  print,
  onPick,
}: RungViewProps) {
  const layout = useMemo(() => layoutRung(rung, available, times), [rung, available, times]);
  // A named time is a constant of the program, so no run records it.
  const read: ReadValue | null = recorded && ((ref) => times.get(ref) ?? recorded(ref));
  const power = read ? rungPower(rung, read) : null;
  const editedPaths = useMemo(() => new Set(hasEdit ? edited.split("\n") : []), [edited, hasEdit]);
  const messages = splitList(problems);
  const number = index + 1;

  const header = (
    <>
      <span className="w-[2em] shrink-0 text-right font-mono text-fg-muted">{number} </span>
      <span className="min-w-0 flex-1 break-words">
        {rung.comment}{" "}
        {editedPaths.has("") ? <span className="text-fg-muted"> · edited</span> : null}
      </span>
      <span className="shrink-0 font-mono text-fg-muted">{rung.id}</span>
    </>
  );

  return (
    <li
      data-rung={rung.id}
      data-selected={selected !== null || undefined}
      className="ladder-rung"
      style={{ width: layout.width * zoom + 6, fontSize: Math.max(11, 12 * zoom) }}
    >
      {print ? (
        <div className="flex gap-[0.75em] px-[0.5em] py-[0.35em] leading-snug">{header}</div>
      ) : (
        <button
          type="button"
          data-rung-id={rung.id}
          data-path=""
          tabIndex={current === "" ? 0 : -1}
          aria-pressed={selected === ""}
          aria-label={`Rung ${number} ${rung.comment}${editedPaths.has("") ? " · edited" : ""} ${rung.id}`}
          onClick={() => onPick(rung.id, "")}
          className={cn(
            "flex w-full gap-[0.75em] px-[0.5em] py-[0.35em] text-left leading-snug hover:bg-sunken",
            selected !== null && "bg-sunken",
          )}
        >
          {header}
        </button>
      )}
      <p className="sr-only">{rungSentence(rung, times)}</p>
      <svg
        width={layout.width * zoom}
        height={layout.height * zoom}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block"
        role="group"
        aria-label={`Rung ${number} diagram`}
      >
        {layout.wires.map((wire, i) => (
          <WirePath key={i} wire={wire} power={power} />
        ))}
        {layout.turns.map((turn) => (
          <TurnMark key={`${turn.kind}${turn.number}${turn.y}`} turn={turn} power={power} />
        ))}
        {layout.st && rung.kind === "st" ? (
          <g data-slot="ladder-st">
            <rect
              x={layout.st.x}
              y={layout.st.y}
              width={layout.st.width}
              height={layout.st.height}
              rx={2}
              strokeWidth={1.5}
              className="fill-panel stroke-fg"
            />
            <text
              x={layout.st.x + 10}
              y={layout.st.y + 15}
              fontSize={LABEL_SIZE}
              fontWeight={700}
              className="fill-fg"
            >
              ST block
            </text>
            {layout.st.lines.map((line, i) => (
              <text
                key={i}
                x={layout.st!.x + 10}
                y={layout.st!.y + 33 + i * 16}
                fontSize={LABEL_SIZE}
                className="fill-fg font-mono whitespace-pre"
              >
                {line}
              </text>
            ))}
          </g>
        ) : null}
        {layout.elements.map((box) => {
          const { path } = box.element;
          const elementPower = power?.elements.get(path);
          const isSelected = selected === path;
          const active = isSelected || print;
          const tag = addressOf(box.element, locations);
          const isEdited = editedPaths.has(path);
          // Keep the visible pin labels in reading order for voice control.
          const block = box.element.kind === "block" ? box.element.item : null;
          const label = block
            ? [
                block.name,
                block.type.toUpperCase(),
                isEdited ? "edited" : null,
                ...(box.pins ?? []).flatMap((pin) => {
                  if (!pin.value) return [pin.left, pin.right];
                  const member = block.name + "." + pin.value;
                  const value = read?.(member);
                  return [pin.value, value == null ? null : valueText(member, value)];
                }),
              ]
                .filter(Boolean)
                .join(" ") + ". "
            : "";
          return (
            <g
              key={path}
              {...(print
                ? {}
                : {
                    role: "button",
                    tabIndex: current === path ? 0 : -1,
                    "aria-pressed": isSelected,
                    onClick: () => onPick(rung.id, path),
                  })}
              aria-label={
                label +
                elementName(
                  box.element,
                  locations,
                  read ? { read, power: elementPower } : undefined,
                  times,
                )
              }
              data-rung-id={rung.id}
              data-path={path}
              data-power={elementPower?.pass}
              data-element={box.element.item.type}
              className="ladder-element"
            >
              <rect
                x={box.x + 2}
                y={box.y}
                width={box.width - 4}
                height={box.height}
                rx={3}
                className={cn(
                  "ladder-hit",
                  isSelected ? "fill-sunken stroke-primary" : "fill-transparent",
                )}
                strokeWidth={isSelected ? 1.5 : 0}
              />
              <ElementSymbol
                box={box}
                power={elementPower}
                read={read}
                times={times}
                edited={isEdited}
              />
              {box.element.kind !== "block" && (isEdited || tag) ? (
                <text
                  x={box.x + box.width / 2}
                  y={box.wire + (NOTE_BELOW[box.element.item.type] ?? NOTE_BELOW_DEFAULT)}
                  fontSize={LABEL_SIZE}
                  textAnchor="middle"
                  className={cn(
                    "fill-fg-muted font-mono",
                    !active && !isEdited && "ladder-address",
                  )}
                >
                  {isEdited ? "edited" : tag}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {messages.length ? (
        <ul className="space-y-1 px-2 pb-2 text-body-sm text-danger-text">
          {messages.map((message) => (
            <li key={message} className="flex items-start gap-1.5">
              <OctagonAlert className="mt-px size-3.5 shrink-0" aria-hidden />
              {message}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** `read` is a new function for every sample; `valuesKey` says whether it reads anything new. */
function sameRung(a: RungViewProps, b: RungViewProps): boolean {
  return (Object.keys(b) as (keyof RungViewProps)[]).every((key) =>
    key === "read" ? (a.read === null) === (b.read === null) : a[key] === b[key],
  );
}

function addressOf(
  element: ReturnType<typeof layoutRung>["elements"][number]["element"],
  locations: ReadonlyMap<string, string>,
): string | null {
  const { item } = element;
  if (item.type === "compare") return locations.get(item.left) ?? null;
  return "tag" in item ? (locations.get(item.tag) ?? null) : null;
}
