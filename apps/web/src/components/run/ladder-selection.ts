"use client";

import type { LadderSourceMap } from "@aiplc/ts-contracts";
import { useSyncExternalStore } from "react";

import type { LadderSelection } from "@/components/ladder/ladder-model";

/**
 * The selected rung or element, one for the ladder, the ST strip and the ST view (design spec
 * §15.4). A small store, like `CursorStore`, so that moving through the text does not draw the
 * whole workspace again.
 */
export class LadderSelectionStore {
  private value: LadderSelection | null = null;
  private readonly listeners = new Set<() => void>();

  get = (): LadderSelection | null => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set = (next: LadderSelection | null): void => {
    if (next?.rung === this.value?.rung && next?.path === this.value?.path) return;
    this.value = next;
    for (const listener of this.listeners) listener();
  };

  /** The text cursor moved: select its rung. The element stays if it is in the same rung. */
  followLine(line: number, map: LadderSourceMap): void {
    const rung = map.find((r) => line >= r.start_line && line <= r.end_line)?.rung;
    if (rung && rung !== this.value?.rung) this.set({ rung, path: "" });
  }
}

const NONE = () => null;

export function useLadderSelection(store: LadderSelectionStore): LadderSelection | null {
  return useSyncExternalStore(store.subscribe, store.get, NONE);
}

/** The ST lines of the selected rung, first and last, or null. */
export function selectedLines(
  selection: LadderSelection | null,
  map: LadderSourceMap | null | undefined,
): readonly [number, number] | null {
  const found = selection && map?.find((r) => r.rung === selection.rung);
  return found ? [found.start_line, found.end_line] : null;
}
