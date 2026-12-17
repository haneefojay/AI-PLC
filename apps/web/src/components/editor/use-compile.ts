"use client";

import type { CompileResult } from "@aiplc/ts-contracts";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, isApiError } from "@/lib/api/errors";
import { compileSource, MAX_SOURCE_BYTES, sourceBytes } from "@/lib/api/toolchain";
import { useOnlineStatus } from "@/lib/use-online-status";
import { usePersistentFlag } from "@/lib/use-persistent-flag";

/** Compile this long after the last keystroke (design spec §6). */
export const COMPILE_PAUSE_MS = 1500;
/** Fallback wait when a 429 carries no readable Retry-After. */
export const DEFAULT_RATE_LIMIT_SECONDS = 30;
export const AUTO_COMPILE_STORAGE_KEY = "zoralogic-compile-when-paused";

export interface CompileOutcome {
  result: CompileResult;
  /** The exact text that was compiled. */
  source: string;
  finishedAt: number;
}

export interface CompileFailure {
  error: ApiError;
  source: string;
  at: number;
}

export type AutoCompilePause = "offline" | "rate_limited" | "too_large" | null;

export interface CompileState {
  /** The latest compile that returned a result for the current or an earlier text. */
  outcome: CompileOutcome | null;
  /** The latest failed request, if it is newer than `outcome`. */
  failure: CompileFailure | null;
  compiling: boolean;
  /** Milliseconds since the request in flight started (0 when idle). */
  elapsedMs: number;
  /** The shown result is for a different text than the one in the editor. */
  stale: boolean;
  /** The text was edited after it was loaded or last compiled. */
  edited: boolean;
  online: boolean;
  /** Seconds until compiling is allowed again after a 429 (0 when not limited). */
  rateLimitSecondsLeft: number;
  autoCompile: boolean;
  setAutoCompile: (on: boolean) => void;
  /** Why "compile when I pause" is not running right now. */
  autoPaused: AutoCompilePause;
  /** Compile now (button, Ctrl B, F7, Retry). Queued if a compile is in flight. */
  compile: () => void;
  canCompile: boolean;
}

/**
 * Compile state for one editor (design spec §6): on demand and 1.5 s after typing stops, one
 * request at a time, latest result wins (a result for text that has since changed is ignored),
 * paused while rate-limited or offline. Diagnostics come only from the compiler.
 */
export function useCompile({
  source,
  enabled = true,
  documentKey = "",
}: {
  source: string;
  /** False for read-only documents: nothing is compiled. */
  enabled?: boolean;
  /** Identifies the open document; a new key starts from "not compiled". */
  documentKey?: string;
}): CompileState {
  const online = useOnlineStatus();
  const [autoCompile, setAutoCompile] = usePersistentFlag(AUTO_COMPILE_STORAGE_KEY, true);
  const [outcome, setOutcome] = useState<CompileOutcome | null>(null);
  const [failure, setFailure] = useState<CompileFailure | null>(null);
  const [flight, setFlight] = useState<{ source: string; startedAt: number } | null>(null);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);
  const now = useClock(flight !== null || rateLimitedUntil !== null ? 200 : null);
  // Reset when another document opens (the "adjust state on prop change" pattern).
  const [session, setSession] = useState({ key: documentKey, mountSource: source });
  const mountSource = session.mountSource;
  if (session.key !== documentKey) {
    setSession({ key: documentKey, mountSource: source });
    setOutcome(null);
    setFailure(null);
    setFlight(null);
  }

  const sourceRef = useRef(source);
  const outcomeRef = useRef(outcome);
  const flightRef = useRef<AbortController | null>(null);
  const queuedRef = useRef(false);
  const startRef = useRef<(text: string) => void>(() => {});
  useEffect(() => {
    sourceRef.current = source;
    outcomeRef.current = outcome;
  });

  const mutation = useMutation({
    mutationFn: ({ text, signal }: { text: string; signal: AbortSignal }) =>
      compileSource(text, signal),
    retry: false,
  });
  const mutateAsync = mutation.mutateAsync;

  const start = useCallback(
    (text: string) => {
      if (flightRef.current) {
        queuedRef.current = true;
        return;
      }
      const controller = new AbortController();
      flightRef.current = controller;
      setFlight({ source: text, startedAt: Date.now() });
      mutateAsync({ text, signal: controller.signal })
        .then(
          (result) => {
            if (controller.signal.aborted) return;
            // Latest result wins: a result for text that has changed since is dropped.
            if (text !== sourceRef.current) return;
            setOutcome({ result, source: text, finishedAt: Date.now() });
            setFailure(null);
          },
          (error: unknown) => {
            if (controller.signal.aborted) return;
            const apiError = isApiError(error) ? error : ApiError.fromNetworkError(error);
            if (apiError.code === "rate_limited") {
              const seconds = apiError.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_SECONDS;
              setRateLimitedUntil(Date.now() + seconds * 1000);
            }
            setFailure({ error: apiError, source: text, at: Date.now() });
          },
        )
        .finally(() => {
          if (controller.signal.aborted) return;
          flightRef.current = null;
          setFlight(null);
          if (queuedRef.current) {
            queuedRef.current = false;
            if (sourceRef.current !== text) startRef.current(sourceRef.current);
          }
        });
    },
    [mutateAsync],
  );
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  // Abort a compile for the previous document, and everything on unmount.
  useEffect(
    () => () => {
      flightRef.current?.abort();
      flightRef.current = null;
      queuedRef.current = false;
    },
    [documentKey],
  );

  // Clear the rate limit once its time has passed; "compile when I pause" then resumes.
  const rateLimited = rateLimitedUntil !== null && now < rateLimitedUntil;
  useEffect(() => {
    if (rateLimitedUntil === null) return;
    const id = setTimeout(
      () => setRateLimitedUntil(null),
      Math.max(0, rateLimitedUntil - Date.now()),
    );
    return () => clearTimeout(id);
  }, [rateLimitedUntil]);

  const tooLarge = sourceBytes(source) > MAX_SOURCE_BYTES;
  const autoPaused: AutoCompilePause = !online
    ? "offline"
    : rateLimited
      ? "rate_limited"
      : tooLarge
        ? "too_large"
        : null;
  const edited = source !== (outcome?.source ?? mountSource);

  // Compile when the user pauses: only after an edit, never on load (state "not compiled").
  useEffect(() => {
    if (!enabled || !autoCompile || autoPaused !== null) return;
    if (source.trim() === "") return;
    if (source === (outcomeRef.current?.source ?? mountSource)) return;
    const timer = setTimeout(() => start(sourceRef.current), COMPILE_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [enabled, autoCompile, autoPaused, source, start, mountSource]);

  const compile = useCallback(() => {
    if (!enabled || rateLimited || !online) return;
    start(sourceRef.current);
  }, [enabled, rateLimited, online, start]);

  const shownFailure = failure && (!outcome || failure.at > outcome.finishedAt) ? failure : null;

  return {
    outcome,
    failure: shownFailure,
    compiling: flight !== null,
    elapsedMs: flight ? Math.max(0, now - flight.startedAt) : 0,
    stale: outcome !== null && (outcome.source !== source || flight !== null),
    edited,
    online,
    rateLimitSecondsLeft: rateLimited ? Math.ceil((rateLimitedUntil - now) / 1000) : 0,
    autoCompile,
    setAutoCompile,
    autoPaused,
    compile,
    canCompile: enabled && online && !rateLimited && flight === null,
  };
}

/** `Date.now()`, refreshed every `intervalMs` while a value is given. */
function useClock(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
