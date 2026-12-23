import type { IoPoint, PlantComponent, TraceSignal } from "@aiplc/ts-contracts";

/** A view of the time axis in ms: `[from, to)`. */
export interface TimeView {
  from: number;
  to: number;
}

/** Index of the last sample at or before `ms`, clamped to the trace; -1 for an empty trace. */
export function indexAt(t: readonly number[], ms: number): number {
  const n = t.length;
  if (n === 0) return -1;
  if (ms <= t[0]) return 0;
  if (ms >= t[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The samples a view needs: one before its start and one after its end, so lines reach the edges. */
export function viewIndices(t: readonly number[], view: TimeView): [number, number] {
  if (t.length === 0) return [0, -1];
  const k0 = indexAt(t, view.from);
  const k1 = Math.min(t.length - 1, indexAt(t, view.to) + 1);
  return [k0, k1];
}

/** A run of equal BOOL samples, from its first sample's time to the next edge (or the end). */
export interface BoolRun {
  from: number;
  to: number;
  on: boolean;
}

/**
 * BOOL samples in a view as runs. Every edge is kept (design spec §11.5), so a short pulse is never
 * lost however far the view is zoomed out.
 */
export function boolRuns(
  t: readonly number[],
  values: readonly (boolean | number)[],
  view: TimeView,
  endMs: number,
): BoolRun[] {
  const [k0, k1] = viewIndices(t, view);
  const runs: BoolRun[] = [];
  for (let k = k0; k <= k1 && k < values.length; k++) {
    const on = Boolean(values[k]);
    const last = runs[runs.length - 1];
    if (last && last.on === on) continue;
    if (last) last.to = t[k];
    runs.push({ from: t[k], to: endMs, on });
  }
  // The last run ends at the next sample after the view, or at the trace's end.
  if (runs.length && k1 + 1 < t.length) runs[runs.length - 1].to = Math.min(endMs, t[k1 + 1]);
  return runs;
}

/** A point on a decimated line: time in ms and the value. */
export type LinePoint = [number, number];

/**
 * Numeric samples in a view reduced to at most four points per pixel column: the first, the
 * minimum, the maximum and the last, in time order. Extremes and the line's shape survive; the
 * number of points depends on the width, not the trace length.
 */
export function decimateMinMax(
  t: readonly number[],
  values: readonly (boolean | number)[],
  view: TimeView,
  columns: number,
): LinePoint[] {
  const [k0, k1] = viewIndices(t, view);
  const last = Math.min(k1, values.length - 1);
  if (last < k0) return [];
  const cols = Math.max(1, Math.floor(columns));
  if (last - k0 + 1 <= cols * 2) {
    const all: LinePoint[] = [];
    for (let k = k0; k <= last; k++) all.push([t[k], Number(values[k])]);
    return all;
  }
  const span = view.to - view.from || 1;
  const out: LinePoint[] = [];
  let col = Number.NaN;
  let first = 0;
  let lo = 0;
  let hi = 0;
  let end = 0;
  const flush = () => {
    const picks = [first, lo, hi, end]
      .filter((k, i, a) => a.indexOf(k) === i)
      .sort((a, b) => a - b);
    for (const k of picks) out.push([t[k], Number(values[k])]);
  };
  for (let k = k0; k <= last; k++) {
    const c = Math.floor(((t[k] - view.from) / span) * cols);
    const v = Number(values[k]);
    if (c !== col) {
      if (!Number.isNaN(col)) flush();
      col = c;
      first = lo = hi = end = k;
      continue;
    }
    if (v < Number(values[lo])) lo = k;
    if (v > Number(values[hi])) hi = k;
    end = k;
  }
  flush();
  return out;
}

/** Raw register value to engineering units, from the I/O point's scale. */
export function toEngineering(point: Pick<IoPoint, "scale">, raw: number): number {
  const s = point.scale;
  if (!s) return raw;
  return s.eng_min + ((raw - s.raw_min) * (s.eng_max - s.eng_min)) / (s.raw_max - s.raw_min);
}

/** Lookups a row needs from the plant definition. */
export interface SignalContext {
  io: ReadonlyMap<string, IoPoint>;
  components: ReadonlyMap<string, PlantComponent>;
}

export function signalContext(io: readonly IoPoint[], components: readonly PlantComponent[]) {
  return {
    io: new Map(io.map((p) => [p.tag, p])),
    components: new Map(components.map((c) => [c.id, c])),
  } satisfies SignalContext;
}

/**
 * The vertical range a numeric signal is drawn over (design spec §11.5): the I/O map's raw scale,
 * 0–100 for percentages, the tank's capacity for litres, 0–1 for a valve position, otherwise the
 * trace's own range (from zero, so a flat line does not fill the row).
 */
export function signalRange(signal: TraceSignal, ctx: SignalContext): [number, number] {
  const point = ctx.io.get(signal.name);
  if (point?.scale) return [point.scale.raw_min, point.scale.raw_max];
  if (signal.unit === "%") return [0, 100];
  const [ref, state] = signal.name.split(".");
  if (state === "position") return [0, 1];
  const comp = ctx.components.get(ref);
  if (state === "level_l" && (comp?.type === "tank" || comp?.type === "settling_tank")) {
    return [0, comp.params.capacity_l];
  }
  let lo = 0;
  let hi = 0;
  for (const v of signal.values) {
    const x = Number(v);
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

/** A number with one decimal below 100 and none above, and its unit ("57.6 %", "6.0 L/s"). */
export function formatNumber(x: number, unit?: string | null): string {
  const text = x.toFixed(Math.abs(x) >= 100 ? 0 : 1);
  return unit ? `${text} ${unit}` : text;
}

/**
 * A sample in words. BOOL is TRUE or FALSE; an INT with a scale shows the raw register and its
 * engineering value ("5760 · 57.6 %"); a REAL shows one decimal and its unit.
 */
export function formatValue(
  signal: Pick<TraceSignal, "name" | "type" | "unit">,
  value: boolean | number | undefined,
  ctx?: Pick<SignalContext, "io">,
): string {
  if (value === undefined) return "—";
  if (signal.type === "BOOL") return value ? "TRUE" : "FALSE";
  const x = Number(value);
  const point = ctx?.io.get(signal.name);
  if (signal.type === "INT") {
    if (point?.scale) return `${x} · ${formatNumber(toEngineering(point, x), point.unit)}`;
    return signal.unit ? `${x} ${signal.unit}` : String(x);
  }
  if (signal.name.endsWith(".position")) return `${(x * 100).toFixed(0)} % open`;
  return formatNumber(x, signal.unit);
}

/** Seconds with two decimals, the trace's resolution ("12.15"). */
export function formatSeconds(ms: number): string {
  return (ms / 1000).toFixed(2);
}

/** Axis ticks in seconds for a view: 1, 2, 5, 10 … s apart, about one per 80 px. */
export function axisTicks(view: TimeView, widthPx: number): number[] {
  const spanS = (view.to - view.from) / 1000;
  if (spanS <= 0 || widthPx <= 0) return [];
  const target = Math.max(2, Math.floor(widthPx / 80));
  const raw = spanS / target;
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300];
  const step = steps.find((s) => s >= raw) ?? 600;
  const ticks: number[] = [];
  const first = Math.ceil(view.from / 1000 / step - 1e-9) * step;
  for (let s = first; s <= view.to / 1000 + 1e-9; s += step) ticks.push(Number(s.toFixed(3)));
  return ticks;
}

/** A view zoomed by `factor` (< 1 in, > 1 out) around `centreMs`, kept inside the trace. */
export function zoomView(
  view: TimeView,
  factor: number,
  centreMs: number,
  durationMs: number,
  minSpanMs: number,
): TimeView {
  const span = Math.min(durationMs, Math.max(minSpanMs, (view.to - view.from) * factor));
  const ratio = view.to > view.from ? (centreMs - view.from) / (view.to - view.from) : 0.5;
  return clampView(centreMs - span * ratio, span, durationMs);
}

/** A view moved by `deltaMs`, kept inside the trace. */
export function panView(view: TimeView, deltaMs: number, durationMs: number): TimeView {
  return clampView(view.from + deltaMs, view.to - view.from, durationMs);
}

function clampView(from: number, span: number, durationMs: number): TimeView {
  const start = Math.min(Math.max(0, from), Math.max(0, durationMs - span));
  return { from: start, to: start + span };
}
