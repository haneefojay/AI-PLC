"use client";

import { useEffect, useState } from "react";

import { isApiError } from "@/lib/api/errors";

/** "30 s", "4 min", "1 h 5 min": a short, readable wait. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * Seconds left of a `429` wait for the latest error of a form, counting down once a second
 * (0 when the error is not a 429). Without a readable `Retry-After`, `fallbackSeconds` is used.
 */
export function useRetryAfter(error: unknown, fallbackSeconds = 30): number {
  const total =
    isApiError(error) && error.code === "rate_limited"
      ? (error.retryAfterSeconds ?? fallbackSeconds)
      : 0;
  const [elapsed, setElapsed] = useState<{ error: unknown; seconds: number }>({
    error,
    seconds: 0,
  });
  // A new error starts a new wait (adjusting state while rendering, not in an effect).
  if (elapsed.error !== error) setElapsed({ error, seconds: 0 });

  useEffect(() => {
    if (total <= 0) return;
    const started = Date.now();
    const id = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      setElapsed({ error, seconds });
      if (seconds >= total) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [error, total]);

  return Math.max(0, total - (elapsed.error === error ? elapsed.seconds : 0));
}
