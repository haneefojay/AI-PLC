"use client";

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Map<string, Set<() => void>>();

function read(key: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored === "true";
  } catch {
    return fallback;
  }
}

/**
 * A boolean preference kept in localStorage (wrapped in try/catch: storage can be blocked) and
 * shared by every component that reads the same key. Server rendering uses the fallback.
 */
export function usePersistentFlag(
  key: string,
  fallback: boolean,
): [boolean, (on: boolean) => void] {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const set = listeners.get(key) ?? new Set();
      set.add(onChange);
      listeners.set(key, set);
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) onChange();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        set.delete(onChange);
        window.removeEventListener("storage", onStorage);
      };
    },
    [key],
  );
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, fallback),
    () => fallback,
  );
  const setValue = useCallback(
    (on: boolean) => {
      try {
        localStorage.setItem(key, String(on));
      } catch {
        // Storage blocked: the choice lasts until reload only through the listeners below.
      }
      listeners.get(key)?.forEach((listener) => listener());
    },
    [key],
  );
  return [value, setValue];
}
