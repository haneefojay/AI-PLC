"use client";

import type { DiagramLink } from "@aiplc/ts-contracts";
import { useMemo } from "react";

import type { TraceSnapshot } from "@/components/trace/trace-store";
import { formatSeconds, indexAt } from "@/components/trace/trace-math";
import { cn } from "@/lib/utils";

import { ComposedView } from "./composed-view";
import {
  sampleReader,
  activeFaultIds,
  deviceStates,
  isPassive,
  plantDescription,
  type DeviceState,
  type PlantModel,
} from "./plant-model";
import {
  FaultFrame,
  isTank,
  itemBox,
  labelRight,
  PassiveSymbol,
  SymbolLabels,
  SymbolShape,
  type Box,
} from "./symbols";

export interface PlantViewProps {
  plant: PlantModel;
  /** The trace being played or streamed; the drawing shows its sample at `cursorMs`. */
  snapshot: TraceSnapshot;
  cursorMs: number;
  className?: string;
}

/**
 * The plant drawn from its definition's diagram, showing every device's state at the cursor
 * (design spec §11.4). Static: flow is shown by the energised device and its figure, so there is
 * nothing to animate and reduced motion changes nothing.
 */
export function PlantView({ plant, snapshot, cursorMs, className }: PlantViewProps) {
  const diagram = plant.spec.diagram;
  const k = Math.max(0, indexAt(snapshot.t, cursorMs));
  const ms = snapshot.t[k] ?? 0;
  // Live chunks append to the same event and value arrays, even at a stationary cursor.
  const active = useMemo(() => activeFaultIds(snapshot.events, ms), [snapshot, ms]);
  const states = useMemo(
    () => deviceStates(plant, snapshot.byName, k, active),
    [plant, snapshot, k, active],
  );

  if (!diagram && plant.spec.version === 2) {
    return (
      <ComposedView
        plant={plant}
        read={snapshot.t.length ? sampleReader(snapshot.byName, k) : undefined}
        active={active}
      />
    );
  }
  if (!diagram) {
    return (
      <p className={cn("p-3 text-body-md text-fg-muted", className)}>
        This plant has no diagram layout, so it cannot be drawn. Its I/O map and the trace show
        every value.
      </p>
    );
  }

  const byRef = new Map(states.map((s) => [s.ref, s]));
  const passive = diagram.items.filter(isPassive);
  const devices = diagram.items.filter((it) => !isPassive(it));
  const boxes = new Map([
    ...devices.map((it) => [it.ref, itemBox(it, byRef.get(it.ref)!.tag)] as const),
    ...passive.map((it) => [it.id, itemBox(it)] as const),
  ]);
  const ends = new Map(
    devices.map((it) => [it.ref, labelRight(it, byRef.get(it.ref)!, boxes.get(it.ref)!)]),
  );

  return (
    <svg
      data-slot="plant-view"
      role="img"
      aria-label={plantDescription(plant, formatSeconds(ms), states)}
      viewBox={`-8 -16 ${diagram.width + 30} ${diagram.height + 34}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn("block size-full font-sans", className)}
    >
      <g data-part="links">
        {diagram.links.map((link) => {
          const a = boxes.get(link.from);
          const b = boxes.get(link.to);
          if (!a || !b) return null;
          return (
            <path
              key={`${link.from}-${link.to}`}
              d={linkPath(link, a, b, ends.get(link.from) ?? a.x + a.w, plant)}
              fill="none"
              className="stroke-fg-muted"
              strokeWidth={link.kind === "pipe" ? 2 : 1}
              strokeDasharray={link.kind === "signal" ? "3 3" : undefined}
            />
          );
        })}
      </g>
      {passive.map((item) => (
        <PassiveSymbol key={item.id} item={item} box={boxes.get(item.id)!} />
      ))}
      {devices.map((item) => {
        const state = byRef.get(item.ref)!;
        const box = boxes.get(item.ref)!;
        const comp = plant.components.get(item.ref);
        return (
          <g
            key={item.ref}
            data-ref={item.ref}
            data-state={stateKey(state)}
            data-faulted={state.fault ? "true" : undefined}
          >
            <SymbolShape item={item} state={state} box={box} spec={plant.spec} />
            <SymbolLabels item={item} state={state} box={box} name={comp?.name} />
            <FaultFrame
              item={item}
              state={state}
              box={box}
              labelEnd={ends.get(item.ref)!}
              plant={plant}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** A short machine-readable state, for tests and styling hooks. */
function stateKey(s: DeviceState): string {
  if (isTank(s.symbol)) return s.overflow ? "overflow" : "level";
  if (s.pressed) return "pressed";
  if (s.symbol === "selector") return s.turned ? "turned" : "rest";
  return s.on ? "on" : "off";
}

/** A point on a box's edge facing another box (links are orthogonal). */
function anchor(b: Box, toward: Box): { x: number; y: number } {
  const dx = toward.cx - b.cx;
  const dy = toward.cy - b.cy;
  if (Math.abs(dx) > Math.abs(dy)) return { x: dx > 0 ? b.x + b.w : b.x, y: b.cy };
  return { x: b.cx, y: dy > 0 ? b.y + b.h : b.y };
}

/** How far a pipe drops beside a device under a tank before it turns into its side port. */
const PORT_GAP = 8;

/**
 * The pipe between a tank and a device under it. It meets the tank's bottom where the pipe is, so
 * it never runs along the tank's outline: straight down to the device, or, for a valve and a device
 * that is not under the tank, down beside it and into its side port.
 */
function dropPath(tank: Box, device: Box, sidePort: boolean): string {
  const bottom = tank.y + tank.h;
  const right = tank.x + tank.w;
  if (!sidePort && device.cx >= tank.x + PORT_GAP && device.cx <= right - PORT_GAP) {
    return `M${device.cx} ${bottom} V${device.y}`;
  }
  if (device.x >= tank.x + 2 * PORT_GAP) {
    return `M${Math.min(device.x, right) - PORT_GAP} ${bottom} V${device.cy} H${device.x}`;
  }
  const port = device.x + device.w;
  return `M${Math.max(port, tank.x) + PORT_GAP} ${bottom} V${device.cy} H${port}`;
}

/**
 * Pipes run horizontally then vertically, entering a tank from above near its left wall; a device
 * under a tank is joined to the tank's bottom. Signal links are straight and dashed, and leave a
 * side-labelled device after its labels, so they never cross text.
 */
function linkPath(link: DiagramLink, a: Box, b: Box, fromLabelEnd: number, plant: PlantModel) {
  let p1 = anchor(a, b);
  let p2 = anchor(b, a);
  if (link.kind === "pipe") {
    const from = plant.components.get(link.from)?.type;
    const to = plant.components.get(link.to)?.type;
    if (isTank(from) && b.y >= a.y + a.h) return dropPath(a, b, to === "valve");
    if (isTank(to) && a.y >= b.y + b.h) return dropPath(b, a, from === "valve");
    if (isTank(to) && a.cy < b.y) p2 = { x: b.x + 14, y: b.y };
    return `M${p1.x} ${p1.y} H${p2.x} V${p2.y}`;
  }
  if (p1.x === a.x + a.w && b.cx > a.cx) p1 = { x: Math.min(fromLabelEnd, p2.x - 8), y: a.cy };
  return `M${p1.x} ${p1.y} L${p2.x} ${p2.y}`;
}

export type { DeviceState };
