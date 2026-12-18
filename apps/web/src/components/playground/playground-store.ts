"use client";

import { useCallback, useSyncExternalStore } from "react";

import { findExample, type StExample } from "@/components/editor/examples";

export const PLAYGROUND_STORAGE_KEY = "zoralogic-playground";

/** The one editable file of the playground, kept in this browser only (design spec §6). */
export interface ScratchFile {
  /** New for every replacement, so the editor never reuses another file's model or history. */
  id: string;
  fileName: string;
  source: string;
  /** The example it was copied from, for "Changes vs example". */
  baseExampleId: string | null;
}

export interface PlaygroundState {
  open: { kind: "example"; exampleId: string } | { kind: "scratch" } | null;
  scratch: ScratchFile | null;
}

export const EMPTY_PLAYGROUND: PlaygroundState = { open: null, scratch: null };

/** What the editor shows for the current state. */
export type OpenDocument =
  | { kind: "example"; key: string; fileName: string; source: string; example: StExample }
  | {
      kind: "scratch";
      key: string;
      fileName: string;
      source: string;
      base: StExample | null;
    };

export function openDocument(state: PlaygroundState): OpenDocument | null {
  if (state.open?.kind === "example") {
    const example = findExample(state.open.exampleId);
    if (!example) return null;
    return {
      kind: "example",
      key: `example/${example.id}`,
      fileName: example.fileName,
      source: example.source,
      example,
    };
  }
  if (state.open?.kind === "scratch" && state.scratch) {
    return {
      kind: "scratch",
      key: `scratch/${state.scratch.id}`,
      fileName: state.scratch.fileName,
      source: state.scratch.source,
      base: state.scratch.baseExampleId ? (findExample(state.scratch.baseExampleId) ?? null) : null,
    };
  }
  return null;
}

/** Parse stored state defensively: storage is user-controlled and may hold anything. */
export function parsePlaygroundState(raw: string | null): PlaygroundState {
  if (!raw) return EMPTY_PLAYGROUND;
  try {
    const value = JSON.parse(raw) as Partial<PlaygroundState>;
    const scratch =
      value.scratch &&
      typeof value.scratch.fileName === "string" &&
      typeof value.scratch.source === "string"
        ? {
            id:
              typeof value.scratch.id === "string" && value.scratch.id ? value.scratch.id : "saved",
            fileName: value.scratch.fileName,
            source: value.scratch.source,
            baseExampleId:
              typeof value.scratch.baseExampleId === "string" ? value.scratch.baseExampleId : null,
          }
        : null;
    const open =
      value.open?.kind === "example" && typeof value.open.exampleId === "string"
        ? { kind: "example" as const, exampleId: value.open.exampleId }
        : value.open?.kind === "scratch" && scratch
          ? { kind: "scratch" as const }
          : null;
    return { open, scratch };
  } catch {
    return EMPTY_PLAYGROUND;
  }
}

let cachedRaw: string | null | undefined;
let cachedState: PlaygroundState = EMPTY_PLAYGROUND;
let memoryState: PlaygroundState | null = null;
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return localStorage.getItem(PLAYGROUND_STORAGE_KEY);
  } catch {
    return null;
  }
}

function snapshot(): PlaygroundState {
  if (memoryState) return memoryState;
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedState = parsePlaygroundState(raw);
  }
  return cachedState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === PLAYGROUND_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(next: PlaygroundState): void {
  try {
    localStorage.setItem(PLAYGROUND_STORAGE_KEY, JSON.stringify(next));
    memoryState = null;
  } catch {
    // Storage blocked or full: keep the file in memory for this page.
    memoryState = next;
  }
  listeners.forEach((listener) => listener());
}

/** Whether the playground holds the user's own work (a scratch file), for the sign-out prompt. */
export function hasPlaygroundDraft(): boolean {
  return snapshot().scratch !== null;
}

/** Remove the playground's documents from this browser (sign-out, docs/specs/auth.md §12.2). */
export function clearPlaygroundStorage(): void {
  try {
    localStorage.removeItem(PLAYGROUND_STORAGE_KEY);
  } catch {
    // Storage blocked: the state lived in memory only.
  }
  memoryState = null;
  cachedRaw = undefined;
  cachedState = EMPTY_PLAYGROUND;
  listeners.forEach((listener) => listener());
}

/**
 * The playground's open document and scratch file, saved to localStorage on every change so a
 * reload or going offline loses nothing (design spec §6).
 */
export function usePlaygroundState(): [
  PlaygroundState,
  (update: (state: PlaygroundState) => PlaygroundState) => void,
] {
  const state = useSyncExternalStore(subscribe, snapshot, () => EMPTY_PLAYGROUND);
  const update = useCallback((fn: (state: PlaygroundState) => PlaygroundState) => {
    write(fn(snapshot()));
  }, []);
  return [state, update];
}

/** A scratch file name from a user's file, keeping only safe characters. */
export function scratchFileName(name: string | null | undefined): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64);
  if (!cleaned || cleaned === ".st") return "untitled.st";
  return cleaned.toLowerCase().endsWith(".st") ? cleaned : `${cleaned}.st`;
}

/** A short id for a new scratch file (works without a secure context, unlike randomUUID). */
export function newScratchId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
