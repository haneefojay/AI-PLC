"use client";

import "./ladder.css";

import type { LadderModel } from "@aiplc/ts-contracts";
import { useCallback, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";

import { useElementWidth } from "@/lib/use-element-width";
import { cn } from "@/lib/utils";

import { layoutRung, naturalWidth } from "./ladder-layout";
import {
  ioLocations,
  namedTimes,
  rungElements,
  rungRefs,
  type ElementPath,
  type LadderSelection,
} from "./ladder-model";
import type { ReadValue } from "./ladder-power";
import { joinList, RungView } from "./ladder-rung";

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;
/** The rails and the scroll area's padding on both sides. */
const GUTTER = 22;

export const clampZoom = (zoom: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 20) / 20));

export interface LadderDiagramHandle {
  /** The largest zoom up to 100 % at which no rung wraps. */
  fitZoom: () => number;
}

export interface LadderDiagramProps {
  model: LadderModel;
  /** What the diagram is of, for assistive technology: "Ladder of motor_control, v4". */
  label: string;
  /** Reads the values at the cursor. Null: there is no power flow to show. */
  read: ReadValue | null;
  selection: LadderSelection | null;
  onSelect: (selection: LadderSelection | null) => void;
  zoom: number;
  onZoom: (zoom: number) => void;
  /** Elements changed since the program was saved, by rung. */
  edited?: ReadonlyMap<string, readonly ElementPath[]>;
  /** Problems found in an edit, by rung. */
  problems?: ReadonlyMap<string, readonly string[]>;
  className?: string;
  ref?: Ref<LadderDiagramHandle>;
}

/**
 * A `ladder.v1` program as an IEC 61131-3 ladder diagram (design spec §15). It is one tab stop: the
 * arrow keys move between the elements of a rung and between rungs, Enter selects.
 */
export function LadderDiagram({
  model,
  label,
  read,
  selection,
  onSelect,
  zoom,
  onZoom,
  edited,
  problems,
  className,
  ref,
}: LadderDiagramProps) {
  const [measureRef, width] = useElementWidth<HTMLDivElement>();
  const root = useRef<HTMLDivElement | null>(null);
  const setRoot = useCallback(
    (node: HTMLDivElement | null) => {
      root.current = node;
      measureRef(node);
    },
    [measureRef],
  );
  const locations = useMemo(() => ioLocations(model), [model]);
  const times = useMemo(() => namedTimes(model), [model]);
  const refs = useMemo(() => model.rungs.map(rungRefs), [model]);
  const available = Math.max(240, Math.floor(((width || 900) - GUTTER) / zoom));

  const [moved, setMoved] = useState<LadderSelection | null>(null);
  const known = (at: LadderSelection | null) =>
    at && model.rungs.some((rung) => rung.id === at.rung) ? at : null;
  const current = known(moved) ?? known(selection) ?? { rung: model.rungs[0].id, path: "" };

  useImperativeHandle(
    ref,
    () => ({
      fitZoom: () => {
        const widest = Math.max(...model.rungs.map((rung) => naturalWidth(rung, times)));
        return clampZoom(Math.min(1, Math.floor((((width || 900) - GUTTER) / widest) * 20) / 20));
      },
    }),
    [model, times, width],
  );

  const pick = useCallback(
    (rung: string, path: ElementPath) => {
      setMoved({ rung, path });
      onSelect({ rung, path });
    },
    [onSelect],
  );

  const moveTo = (next: LadderSelection) => {
    setMoved(next);
    const target = [...(root.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find(
      (node) => node.dataset.rungId === next.rung && node.dataset.path === next.path,
    );
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = model.rungs.findIndex((rung) => rung.id === current.rung);
    const stops = (i: number) => ["", ...rungElements(model.rungs[i]).map((e) => e.path)];
    const row = stops(index);
    const at = Math.max(0, row.indexOf(current.path));
    const along = (i: number) =>
      moveTo({ rung: current.rung, path: row[Math.min(row.length - 1, Math.max(0, i))] });
    switch (event.key) {
      case "ArrowRight":
        along(at + 1);
        break;
      case "ArrowLeft":
        along(at - 1);
        break;
      case "Home":
        along(0);
        break;
      case "End":
        along(row.length - 1);
        break;
      case "ArrowUp":
      case "ArrowDown": {
        const next = index + (event.key === "ArrowDown" ? 1 : -1);
        if (next < 0 || next >= model.rungs.length) break;
        const path = nearest(model, index, current.path, next, available);
        moveTo({ rung: model.rungs[next].id, path });
        break;
      }
      case "Enter":
      case " ":
        pick(current.rung, current.path);
        break;
      case "Escape":
        if (!selection) return;
        onSelect(null);
        break;
      case "+":
      case "=":
        onZoom(clampZoom(zoom + 0.1));
        break;
      case "-":
        onZoom(clampZoom(zoom - 0.1));
        break;
      case "0":
        onZoom(1);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={setRoot}
      data-slot="ladder-diagram"
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn("overflow-auto bg-panel", className)}
    >
      <ol className="w-fit min-w-full px-2 py-3">
        {model.rungs.map((rung, i) => (
          <RungView
            key={rung.id}
            rung={rung}
            index={i}
            available={available}
            zoom={zoom}
            locations={locations}
            times={times}
            read={read}
            valuesKey={read ? refs[i].map((name) => String(read(name))).join() : ""}
            selected={selection?.rung === rung.id ? selection.path : null}
            current={current.rung === rung.id ? current.path : null}
            edited={joinList(edited?.get(rung.id) ?? [])}
            hasEdit={edited?.has(rung.id) ?? false}
            problems={joinList(problems?.get(rung.id) ?? [])}
            print={false}
            onPick={pick}
          />
        ))}
      </ol>
    </div>
  );
}

/** The element of the next rung closest to the current one, or its header from a header. */
function nearest(
  model: LadderModel,
  from: number,
  path: ElementPath,
  to: number,
  available: number,
): ElementPath {
  if (path === "") return "";
  const centre = (box: { x: number; width: number }) => box.x + box.width / 2;
  const times = namedTimes(model);
  const here = layoutRung(model.rungs[from], available, times).elements.find(
    (box) => box.element.path === path,
  );
  const boxes = layoutRung(model.rungs[to], available, times).elements;
  if (!here || !boxes.length) return "";
  const x = centre(here);
  return boxes.reduce((best, box) =>
    Math.abs(centre(box) - x) < Math.abs(centre(best) - x) ? box : best,
  ).element.path;
}
