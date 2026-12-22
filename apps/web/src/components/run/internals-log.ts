import type { InternalValues } from "@aiplc/ts-contracts";

/**
 * What the PLC held inside during one scenario (docs/specs/internal-values.md): the reads of a
 * finished run, or those of a live one as they arrive. Display only.
 */

/** A read further than this from the cursor says nothing about that moment (spec §4). */
export const MAX_READ_DISTANCE_MS = 100;
/** Live reads arrive a little after the I/O they belong to: until then the last one stands. */
export const MAX_LIVE_WAIT_MS = 1000;

export type InternalValue = boolean | number;

export interface InternalsSnapshot {
  t: readonly number[];
  columns: ReadonlyMap<string, readonly InternalValue[]>;
  live: boolean;
}

export function storedInternals(record: InternalValues): InternalsSnapshot {
  return {
    t: record.t_ms,
    columns: new Map(record.values.map(({ name, values }) => [name, values])),
    live: false,
  };
}

/** The reads of a live scenario. A chunk that does not fit is left out: it becomes a gap. */
export class InternalsLog {
  private readonly t: number[] = [];
  private readonly columns = new Map<string, InternalValue[]>();
  private snapshot: InternalsSnapshot = { t: this.t, columns: this.columns, live: true };
  private readonly listeners = new Set<() => void>();

  getSnapshot = (): InternalsSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  append(chunk: { t_ms: number[]; values: Record<string, InternalValue[]> }): void {
    const { t_ms, values } = chunk;
    const names = Object.keys(values);
    const first = this.t.length === 0;
    const fits =
      t_ms.every((t, i) => t > (i ? t_ms[i - 1] : (this.t.at(-1) ?? -1))) &&
      names.every((name) => [1, t_ms.length].includes(values[name].length)) &&
      (first || (names.length === this.columns.size && names.every((n) => this.columns.has(n))));
    if (!fits) return;
    this.t.push(...t_ms);
    for (const name of names) {
      const column = this.columns.get(name) ?? [];
      this.columns.set(name, column);
      // One value for the whole chunk means that it did not change.
      const sent = values[name];
      column.push(...(sent.length === t_ms.length ? sent : t_ms.map(() => sent[0])));
    }
    // The arrays only ever grow, so readers of the old snapshot are not disturbed.
    this.snapshot = { ...this.snapshot };
    for (const listener of this.listeners) listener();
  }
}

/** The read that shows the moment `at`, or null when there is none close enough. */
export function readIndexAt({ t, live }: InternalsSnapshot, at: number): number | null {
  if (!t.length) return null;
  let low = 0;
  let high = t.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (t[middle] < at) low = middle + 1;
    else high = middle;
  }
  if (low === t.length) {
    const late = at - t[low - 1];
    return late <= (live ? MAX_LIVE_WAIT_MS : MAX_READ_DISTANCE_MS) ? low - 1 : null;
  }
  const nearest = low > 0 && at - t[low - 1] <= t[low] - at ? low - 1 : low;
  return Math.abs(t[nearest] - at) <= MAX_READ_DISTANCE_MS ? nearest : null;
}
