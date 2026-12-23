"use client";

import type { TraceEvent, TraceSignal } from "@aiplc/ts-contracts";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { TriangleAlertIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { TagChip } from "@/components/domain/tag-chip";
import { Button } from "@/components/ui/button";
import { useElementWidth } from "@/lib/use-element-width";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

import {
  axisTicks,
  boolRuns,
  decimateMinMax,
  formatSeconds,
  formatValue,
  panView,
  signalRange,
  zoomView,
  type SignalContext,
  type TimeView,
} from "./trace-math";
import type { TraceSnapshot } from "./trace-store";
import { handlePlaybackKey, type Playback } from "./use-playback";

/** Row geometry in px. */
export const ROW_H = 26;
const GROUP_H = 22;
const LANE_H = 22;
const RIGHT_PAD = 8;
/** Below this many rows every row is rendered; above it rows are virtualised. */
export const VIRTUALISE_AFTER = 40;
/** The narrowest view, so zooming in always shows a few samples. */
const MIN_SPAN_SAMPLES = 10;

const NARROW = "(max-width: 1360px)";

export interface TraceViewerProps {
  snapshot: TraceSnapshot;
  playback: Playback;
  /** I/O map and components, for scaling and ranges. */
  context: SignalContext;
  className?: string;
}

type Item =
  { kind: "group"; label: string; count: number } | { kind: "signal"; signal: TraceSignal };

/**
 * Signals over time, logic-analyser style (design spec §11.5): event lanes, then I/O and plant
 * state rows with their value at the cursor. Reads one trace store, so the same component plays a
 * recorded trace and follows a live one.
 */
export function TraceViewer({ snapshot, playback, context, className }: TraceViewerProps) {
  const narrow = useMediaQuery(NARROW);
  const nameW = narrow ? 104 : 164;
  const valueW = narrow ? 64 : 76;
  const waveLeft = nameW + valueW;

  const [measureRef, contentW] = useElementWidth<HTMLDivElement>();
  const waveW = Math.max(0, contentW - waveLeft - RIGHT_PAD);

  const duration = Math.max(snapshot.durationMs, snapshot.stepMs);
  const minSpan = snapshot.stepMs * MIN_SPAN_SAMPLES;
  const [zoom, setZoom] = useState<TimeView | null>(null);
  const view = useMemo(() => {
    if (!zoom) return { from: 0, to: duration };
    // Keep the cursor in view while it plays past the zoomed window.
    const span = zoom.to - zoom.from;
    if (playback.cursorMs > zoom.to)
      return panView(zoom, playback.cursorMs - zoom.to + span * 0.1, duration);
    if (playback.cursorMs < zoom.from)
      return panView(zoom, playback.cursorMs - zoom.from - span * 0.1, duration);
    return zoom;
  }, [zoom, duration, playback.cursorMs]);

  const x = useCallback(
    (ms: number) => ((ms - view.from) / (view.to - view.from || 1)) * waveW,
    [view, waveW],
  );

  const zoomBy = useCallback(
    (factor: number, centre = playback.cursorMs) => {
      const next = zoomView(view, factor, centre, duration, minSpan);
      setZoom(next.to - next.from >= duration ? null : next);
    },
    [duration, minSpan, playback.cursorMs, view],
  );

  const items = useMemo<Item[]>(() => {
    const io = snapshot.signals.filter((s) => s.kind !== "state");
    const state = snapshot.signals.filter((s) => s.kind === "state");
    return [
      { kind: "group", label: "Inputs and outputs", count: io.length },
      ...io.map((signal) => ({ kind: "signal" as const, signal })),
      { kind: "group", label: "Plant state", count: state.length },
      ...state.map((signal) => ({ kind: "signal" as const, signal })),
    ];
  }, [snapshot.signals]);

  const hasGhost = snapshot.signals.some((s) => s.actual_signal);
  const k = playback.cursorIndex;
  const seconds = formatSeconds(playback.cursorMs);

  // Pointer: a click moves the cursor; a drag pans a zoomed view.
  const plotRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; view: TimeView; moved: boolean } | null>(null);
  const msAt = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || waveW <= 0) return null;
    const px = clientX - rect.left - waveLeft;
    if (px < 0) return null;
    return view.from + (Math.min(px, waveW) / waveW) * (view.to - view.from);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || msAt(e.clientX) === null) return;
    drag.current = { x: e.clientX, view, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !zoom) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) < 3 && !d.moved) return;
    d.moved = true;
    const msPerPx = (d.view.to - d.view.from) / (waveW || 1);
    setZoom(panView(d.view, -dx * msPerPx, duration));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const ms = msAt(e.clientX);
    if (ms !== null) playback.seek(ms);
  };

  // Ctrl + wheel zooms around the pointer. React's wheel listener is passive, so attach natively.
  const wheelZoom = useRef(zoomBy);
  useEffect(() => {
    wheelZoom.current = zoomBy;
  });
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left - waveLeft;
      const ms =
        px >= 0 && waveW > 0 ? view.from + (px / waveW) * (view.to - view.from) : undefined;
      wheelZoom.current(e.deltaY < 0 ? 0.8 : 1.25, ms);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [view, waveLeft, waveW]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (handlePlaybackKey(e, playback, snapshot)) {
      e.preventDefault();
      return;
    }
    if (e.key === "+" || e.key === "=") zoomBy(0.5);
    else if (e.key === "-" || e.key === "−" || e.key === "_") zoomBy(2);
    else if (e.key === "0") setZoom(null);
    else return;
    e.preventDefault();
  };

  const cursorX = x(playback.cursorMs);

  return (
    <section
      data-slot="trace-viewer"
      aria-label="Trace"
      className={cn("@container/trace flex min-h-0 min-w-0 flex-col bg-panel", className)}
    >
      <header className="flex h-8 shrink-0 items-center gap-2.5 border-b border-border px-2 text-body-sm">
        <h2 className="text-title-sm">Trace</h2>
        {!narrow ? (
          <span className="whitespace-nowrap text-fg-muted @max-[620px]/trace:hidden">
            {snapshot.signals.length} signals · {snapshot.t.length} samples · step {snapshot.stepMs}{" "}
            ms
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-fg-muted">
          <svg width="22" height="8" aria-hidden="true">
            <path d="M0 7 H8 V1 H22" fill="none" className="stroke-energised" strokeWidth={2} />
          </svg>
          output on
        </span>
        {hasGhost ? (
          <span
            data-part="ghost-legend"
            className="inline-flex items-center gap-1 whitespace-nowrap text-fg-muted"
          >
            <svg width="22" height="8" aria-hidden="true">
              <path
                d="M0 4 H22"
                className="stroke-fg-muted"
                strokeDasharray="4 3"
                strokeWidth={1.25}
              />
            </svg>
            should have read
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-1 whitespace-nowrap">
          <span className="text-fg-muted">View</span>
          <span className="font-mono text-code-sm" data-part="view-range">
            {(view.from / 1000).toFixed(1)}–{(view.to / 1000).toFixed(1)} s
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom in (+)"
            onClick={() => zoomBy(0.5)}
            disabled={view.to - view.from <= minSpan}
          >
            <ZoomInIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom out (−)"
            onClick={() => zoomBy(2)}
            disabled={!zoom}
          >
            <ZoomOutIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Fit the whole trace (0)"
            onClick={() => setZoom(null)}
            disabled={!zoom}
          >
            Fit
          </Button>
        </span>
      </header>

      <div
        ref={plotRef}
        role="group"
        tabIndex={0}
        aria-label={`Trace plot, cursor at ${seconds} s. Left and right arrows move the cursor, Space plays or pauses, plus and minus zoom, 0 fits.`}
        data-part="plot"
        className="relative flex min-h-0 flex-1 flex-col focus-visible:-outline-offset-2"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{ cursor: zoom ? "grab" : "default" }}
      >
        <div ref={measureRef} aria-hidden="true" className="h-0 shrink-0" />
        <EventLanes
          events={snapshot.events}
          io={context.io}
          durationMs={duration}
          x={x}
          waveLeft={waveLeft}
          waveW={waveW}
        />
        <FailureWindows snapshot={snapshot} x={x} waveLeft={waveLeft} waveW={waveW} />
        <Rows
          items={items}
          snapshot={snapshot}
          context={context}
          k={k}
          seconds={seconds}
          view={view}
          waveW={waveW}
          nameW={nameW}
          valueW={valueW}
          narrow={narrow}
        />
        {waveW > 0 && cursorX >= 0 && cursorX <= waveW ? (
          <div
            aria-hidden="true"
            data-part="cursor"
            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-fg"
            style={{ left: waveLeft + cursorX }}
          />
        ) : null}
      </div>

      <Axis
        view={view}
        waveLeft={waveLeft}
        waveW={waveW}
        cursorX={cursorX}
        seconds={seconds}
        narrow={narrow}
      />
    </section>
  );
}

/** Group headers and signal rows; virtualised when there are many. */
function Rows({
  items,
  snapshot,
  context,
  k,
  seconds,
  view,
  waveW,
  nameW,
  valueW,
  narrow,
}: {
  items: Item[];
  snapshot: TraceSnapshot;
  context: SignalContext;
  k: number;
  seconds: string;
  view: TimeView;
  waveW: number;
  nameW: number;
  valueW: number;
  narrow: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtual = items.length > VIRTUALISE_AFTER;
  const groups = useMemo(() => items.flatMap((it, i) => (it.kind === "group" ? [i] : [])), [items]);
  const activeGroup = useRef(0);
  const rangeExtractor = useCallback(
    (range: Range) => {
      activeGroup.current = [...groups].reverse().find((i) => range.startIndex >= i) ?? 0;
      const next = new Set([activeGroup.current, ...defaultRangeExtractor(range)]);
      return [...next].sort((a, b) => a - b);
    },
    [groups],
  );
  // The virtualiser is created either way (hooks run unconditionally) but only used when needed.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.kind === "group" ? GROUP_H : ROW_H),
    overscan: 8,
    rangeExtractor,
  });

  const render = (item: Item, index: number) =>
    item.kind === "group" ? (
      <div
        key={`g-${item.label}`}
        role="presentation"
        className="sticky top-0 z-[5] flex items-center gap-1.5 border-b border-border bg-sunken px-2 text-label-sm"
        style={{ height: GROUP_H }}
        data-index={index}
      >
        {item.label} <span className="font-normal text-fg-muted">{item.count}</span>
      </div>
    ) : (
      <SignalRow
        key={item.signal.name}
        signal={item.signal}
        snapshot={snapshot}
        context={context}
        k={k}
        seconds={seconds}
        view={view}
        waveW={waveW}
        nameW={nameW}
        valueW={valueW}
        narrow={narrow}
      />
    );

  return (
    // Focusable so that the keyboard can scroll a long list; the plot's own keys still work here.
    <div
      ref={scrollRef}
      role="group"
      aria-label="Signals"
      tabIndex={0}
      data-part="rows"
      className="relative z-[1] min-h-0 flex-1 overflow-y-auto focus-visible:-outline-offset-2"
    >
      {virtual ? (
        <div role="list" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((v) => {
            const item = items[v.index];
            const sticky = v.index === activeGroup.current;
            return (
              <div
                key={v.key}
                role={item.kind === "group" ? "presentation" : undefined}
                style={
                  sticky
                    ? { position: "sticky", top: 0, zIndex: 6 }
                    : {
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        transform: `translateY(${v.start}px)`,
                      }
                }
              >
                {render(item, v.index)}
              </div>
            );
          })}
        </div>
      ) : (
        <div role="list">{items.map(render)}</div>
      )}
    </div>
  );
}

function SignalRow({
  signal,
  snapshot,
  context,
  k,
  seconds,
  view,
  waveW,
  nameW,
  valueW,
  narrow,
}: {
  signal: TraceSignal;
  snapshot: TraceSnapshot;
  context: SignalContext;
  k: number;
  seconds: string;
  view: TimeView;
  waveW: number;
  nameW: number;
  valueW: number;
  narrow: boolean;
}) {
  const point = context.io.get(signal.name);
  const value = signal.values[k];
  const text = formatValue(signal, value, context);
  const energised = signal.kind === "output" && signal.type === "BOOL" && Boolean(value);
  const ghost = signal.actual_signal ? snapshot.byName.get(signal.actual_signal) : undefined;
  const ghostValue = ghost?.values[k];
  const [main, eng] = text.split(" · ");

  return (
    <div
      role="listitem"
      data-signal={signal.name}
      data-faulted={signal.faulted || undefined}
      className="flex items-center border-b border-border/60"
      style={{ height: ROW_H }}
    >
      <div className="flex min-w-0 items-center gap-1 px-2" style={{ width: nameW, flex: "none" }}>
        {point ? (
          <TagChip
            tag={signal.name}
            address={narrow ? undefined : (signal.iec_location ?? undefined)}
            energised={energised}
            className="text-code-sm"
          />
        ) : (
          <span className="truncate font-mono text-code-sm text-fg-muted">{signal.name}</span>
        )}
        {signal.faulted ? (
          <TriangleAlertIcon
            aria-label="Fault injected"
            role="img"
            className="size-3 shrink-0 text-warning-text"
          />
        ) : null}
      </div>
      <div
        data-part="value"
        className={cn(
          "h-full border-r border-border px-1.5 text-right font-mono text-code-sm leading-3 whitespace-nowrap tabular-nums",
          "flex flex-col items-end justify-center",
          energised ? "font-semibold text-energised-text" : "text-fg",
        )}
        style={{ width: valueW, flex: "none" }}
      >
        <span className="sr-only">value </span>
        <span>{main}</span>
        {eng ? (
          <span className="text-fg-muted">
            <span className="sr-only">, </span>
            {eng}
          </span>
        ) : null}
      </div>
      <Wave
        signal={signal}
        ghost={ghost}
        revision={snapshot.revision}
        t={snapshot.t}
        endMs={snapshot.durationMs}
        context={context}
        view={view}
        width={waveW}
      />
      <span className="sr-only">
        {` at ${seconds} s.`}
        {signal.faulted ? " Fault injected." : ""}
        {ghost
          ? ` Dashed line: what it should have read, ${ghost.name}, ${formatValue(ghost, ghostValue)}.`
          : ""}
      </span>
    </div>
  );
}

/** One signal's waveform, redrawn only when the data, view or width change. */
const Wave = memo(function Wave({
  signal,
  ghost,
  revision: _revision,
  t,
  endMs,
  context,
  view,
  width,
}: {
  signal: TraceSignal;
  ghost?: TraceSignal;
  revision: number;
  t: readonly number[];
  endMs: number;
  context: SignalContext;
  view: TimeView;
  width: number;
}) {
  const span = view.to - view.from || 1;
  const X = (ms: number) => (((ms - view.from) / span) * width).toFixed(1);
  const output = signal.kind === "output";

  let body: ReactNode = null;
  if (width > 0 && signal.type === "BOOL") {
    const runs = boolRuns(t, signal.values, view, endMs);
    const line = digitalLine(runs, X);
    body = (
      <>
        {output
          ? runs
              .filter((r) => r.on)
              .map((r) => (
                <rect
                  key={`f${r.from}`}
                  x={X(r.from)}
                  y={5}
                  width={Math.max(0, Number(X(r.to)) - Number(X(r.from)))}
                  height={16}
                  className="fill-energised-surface"
                />
              ))
          : null}
        <path d={line} fill="none" className="stroke-fg" strokeWidth={1.5} />
        {output ? (
          <path
            data-part="energised"
            d={runs
              .filter((r) => r.on)
              .map((r) => `M${X(r.from)} 5 H${X(r.to)}`)
              .join(" ")}
            fill="none"
            className="stroke-energised"
            strokeWidth={2.5}
          />
        ) : null}
        {ghost ? (
          <path
            data-part="ghost"
            d={digitalLine(boolRuns(t, ghost.values, view, endMs), X)}
            fill="none"
            className="stroke-fg-muted"
            strokeDasharray="4 3"
            strokeWidth={1.25}
          />
        ) : null}
      </>
    );
  } else if (width > 0) {
    const [lo, hi] = signalRange(signal, context);
    const Y = (v: number) => (23 - ((v - lo) / (hi - lo || 1)) * 18).toFixed(1);
    const points = decimateMinMax(t, signal.values, view, width);
    body = (
      <path
        d={points.map(([ms, v], i) => `${i ? "L" : "M"}${X(ms)} ${Y(v)}`).join(" ")}
        fill="none"
        className="stroke-fg"
        strokeWidth={1.5}
      />
    );
  }

  return (
    <svg
      aria-hidden="true"
      data-part="wave"
      width={width}
      height={ROW_H}
      className="shrink-0 overflow-hidden"
      style={{ marginRight: RIGHT_PAD }}
    >
      {body}
    </svg>
  );
});

function digitalLine(runs: ReturnType<typeof boolRuns>, X: (ms: number) => string): string {
  let d = "";
  let prev: number | null = null;
  for (const r of runs) {
    const y = r.on ? 5 : 21;
    if (prev === null) d += `M${X(r.from)} ${y}`;
    else d += ` V${y}`;
    d += ` H${X(r.to)}`;
    prev = y;
  }
  return d;
}

/** Faults (dashed warning bands) and operator actions (ticks with the tag). */
function EventLanes({
  events,
  io,
  durationMs,
  x,
  waveLeft,
  waveW,
}: {
  events: readonly TraceEvent[];
  io: SignalContext["io"];
  durationMs: number;
  x: (ms: number) => number;
  waveLeft: number;
  waveW: number;
}) {
  const bands: { id: string; from: number; to: number }[] = [];
  const open = new Map<string, number>();
  const pressed = new Set<string>();
  const actions: { signal: string; t: number; label: string }[] = [];
  for (const e of events) {
    if (e.type === "fault_on") open.set(e.fault, e.t_ms);
    else if (e.type === "fault_off") {
      bands.push({ id: e.fault, from: open.get(e.fault) ?? 0, to: e.t_ms });
      open.delete(e.fault);
    } else if (e.type === "action") {
      // A press is recorded as the pressed value (FALSE when normally closed), then the rest value;
      // the release is not a separate action.
      const pressedValue = io.get(e.signal)?.active !== "low";
      if (e.value === !pressedValue && pressed.has(e.signal)) {
        pressed.delete(e.signal);
        continue;
      }
      if (e.value === pressedValue) pressed.add(e.signal);
      const label = typeof e.value === "boolean" ? e.signal : `${e.signal} = ${e.value}`;
      actions.push({ signal: e.signal, t: e.t_ms, label });
    }
  }
  for (const [id, from] of open) bands.push({ id, from, to: durationMs });

  const clip = (px: number) => Math.max(0, Math.min(waveW, px));
  return (
    <div data-part="lanes" className="shrink-0 border-b border-border">
      <div className="flex items-center" style={{ height: LANE_H }}>
        <span className="px-2 text-body-sm text-fg-muted" style={{ width: waveLeft }}>
          Faults
        </span>
        <div className="relative h-full overflow-hidden" style={{ width: waveW }}>
          {bands.length === 0 ? (
            <span className="pl-1 text-body-sm leading-[22px] text-fg-muted">
              none in this scenario
            </span>
          ) : (
            bands.map((b) => {
              const left = clip(x(b.from));
              const right = clip(x(b.to));
              if (right <= left) return null;
              return (
                <div
                  key={`${b.id}-${b.from}`}
                  data-part="fault-band"
                  title={`${b.id}: ${formatSeconds(b.from)}–${formatSeconds(b.to)} s`}
                  className="absolute inset-y-[3px] flex items-center gap-1 overflow-hidden rounded-xs border border-dashed border-warning-border bg-warning-surface px-1 font-mono text-code-sm whitespace-nowrap text-warning-text"
                  style={{ left, width: right - left }}
                >
                  <TriangleAlertIcon aria-hidden="true" className="size-3 shrink-0" />
                  {b.id}
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="flex items-center" style={{ height: LANE_H }}>
        <span className="px-2 text-body-sm text-fg-muted" style={{ width: waveLeft }}>
          Operator
        </span>
        <div className="relative h-full overflow-hidden" style={{ width: waveW }}>
          {actions.map((a) => {
            const left = x(a.t);
            if (left < 0 || left > waveW) return null;
            // Near the right edge the tag is written to the left of its tick.
            const flip = left > waveW - (a.label.length * 7 + 8);
            return (
              <div
                key={`${a.signal}-${a.t}`}
                data-part="action"
                title={`${a.label} at ${formatSeconds(a.t)} s`}
                className="absolute inset-y-0.5 border-l-[1.5px] border-fg"
                style={{ left }}
              >
                <span
                  className={cn(
                    "absolute top-0.5 font-mono text-code-sm whitespace-nowrap text-fg-muted",
                    flip ? "right-[3px]" : "left-[3px]",
                  )}
                >
                  {a.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Assertion failure windows: a flat `danger-surface` tint with a `danger` edge (§9.4). */
function FailureWindows({
  snapshot,
  x,
  waveLeft,
  waveW,
}: {
  snapshot: TraceSnapshot;
  x: (ms: number) => number;
  waveLeft: number;
  waveW: number;
}) {
  const windows = snapshot.assertions.flatMap((a) => a.failures.map((f) => ({ id: a.id, ...f })));
  if (!windows.length) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 z-0"
      style={{ left: waveLeft, width: waveW }}
    >
      {windows.map((w) => {
        const left = Math.max(0, x(w.start_ms));
        const right = Math.min(waveW, x(Math.max(w.end_ms, w.start_ms + snapshot.stepMs)));
        if (right <= left) return null;
        return (
          <div
            key={`${w.id}-${w.start_ms}`}
            data-part="failure-window"
            title={`${w.id}: ${w.message}`}
            className="absolute inset-y-0 border-l-2 border-danger bg-danger-surface"
            style={{ left, width: right - left }}
          />
        );
      })}
    </div>
  );
}

/** Time axis in seconds; the cursor's chip hides the tick label beneath it. */
function Axis({
  view,
  waveLeft,
  waveW,
  cursorX,
  seconds,
  narrow,
}: {
  view: TimeView;
  waveLeft: number;
  waveW: number;
  cursorX: number;
  seconds: string;
  narrow: boolean;
}) {
  const ticks = axisTicks(view, waveW);
  const span = view.to - view.from || 1;
  const chipHalf = narrow ? 30 : 28;
  return (
    <div
      data-part="axis"
      aria-hidden="true"
      className="relative h-5 shrink-0 border-t border-border bg-panel text-code-sm text-fg-muted tabular-nums"
    >
      <div className="absolute inset-y-0" style={{ left: waveLeft, width: waveW }}>
        {ticks.map((s) => {
          const px = ((s * 1000 - view.from) / span) * waveW;
          if (Math.abs(px - cursorX) < chipHalf + 10) return null;
          // Ticks at the ends sit inside the plot instead of being cut off.
          const align = px < 12 ? "" : px > waveW - 12 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span
              key={s}
              data-part="tick"
              className={cn("absolute top-0.5", align)}
              style={{ left: px }}
            >
              {s}
            </span>
          );
        })}
        <span className="absolute top-0.5 left-full pl-0.5">s</span>
        {cursorX >= 0 && cursorX <= waveW ? (
          <span
            data-part="cursor-chip"
            className="absolute top-0.5 -translate-x-1/2 rounded-xs bg-fg px-1 font-mono leading-4 whitespace-nowrap text-panel"
            style={{ left: cursorX }}
          >
            {seconds} s
          </span>
        ) : null}
      </div>
    </div>
  );
}
