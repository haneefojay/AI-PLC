"use client";

import { useSyncExternalStore } from "react";

import type { TraceStore } from "@/components/trace/trace-store";

/**
 * The trace shown in the dock and its cursor, shared with the Program pane's I/O list (design
 * spec §13.3: outputs on at the cursor are energised) without re-rendering the whole workspace
 * on every live sample.
 */
export interface TraceCursor {
  store: TraceStore | null;
  /** Sample index at the cursor. */
  index: number;
  /** Tags with an injected fault active at the cursor. */
  faulted: ReadonlySet<string>;
}

const EMPTY: TraceCursor = { store: null, index: 0, faulted: new Set() };

export class CursorStore {
  private value: TraceCursor = EMPTY;
  private readonly listeners = new Set<() => void>();

  get = (): TraceCursor => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(next: TraceCursor): void {
    const v = this.value;
    if (
      v.store === next.store &&
      v.index === next.index &&
      v.faulted.size === next.faulted.size &&
      [...next.faulted].every((t) => v.faulted.has(t))
    ) {
      return;
    }
    this.value = next;
    for (const listener of this.listeners) listener();
  }

  clear(): void {
    this.set(EMPTY);
  }
}

export function useTraceCursor(cursor: CursorStore): TraceCursor {
  return useSyncExternalStore(cursor.subscribe, cursor.get, () => EMPTY);
}
