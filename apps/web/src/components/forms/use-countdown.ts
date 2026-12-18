"use client";

import { useEffect, useState } from "react";

import { isApiError } from "@/lib/api/errors";

/**
 * Seconds left until `until` (a `Date.now()` timestamp), ticking once a second; 0 when unset or
 * passed. Used for `429` waits from `Retry-After`.
 */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  if (until === null) return 0;
  return Math.max(0, Math.ceil((until - now) / 1000));
}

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
 * Seconds left of a `429` wait for the latest error of a form (0 when the error is not a 429).
 * Without a readable Retry-After, a 30 s wait is assumed.
 */
export function useRetryAfter(error: unknown, fallbackSeconds = 30): number {
  const [until, setUntil] = useState<number | null>(null);
  const [seen, setSeen] = useState<unknown>(null);
  if (error !== seen) {
    setSeen(error);
    setUntil(
      isApiError(error) && error.code === "rate_limited"
        ? Date.now() + (error.retryAfterSeconds ?? fallbackSeconds) * 1000
        : null,
    );
  }
  return useCountdown(until);
}
