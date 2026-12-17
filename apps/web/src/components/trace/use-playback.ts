"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

import { indexAt } from "./trace-math";
import type { TraceSnapshot } from "./trace-store";

/** Playback speeds (design spec §11.3). */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

export interface Playback {
  /** The cursor, on a sample time; every view shows the sample here. */
  cursorMs: number;
  /** Index of the sample at the cursor. */
  cursorIndex: number;
  playing: boolean;
  speed: Speed;
  /** A live trace with the cursor following its newest sample. */
  following: boolean;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** Move the cursor by hand: pauses and stops following a live trace. */
  seek: (ms: number) => void;
  /** Move by whole samples (arrow keys). */
  stepSamples: (n: number) => void;
  setSpeed: (speed: Speed) => void;
  /** Follow a live trace's newest sample again. */
  follow: () => void;
}

export interface Clock {
  now: () => number;
  request: (callback: () => void) => number;
  cancel: (handle: number) => void;
}

const browserClock: Clock = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/**
 * The one clock shared by the plant, the trace and the I/O table (design spec §11.3). Playback
 * moves the cursor at the chosen speed on animation frames; the cursor only changes state when it
 * reaches a new sample, so a 50 ms trace re-renders 20 times a second at 1×.
 */
export function usePlayback(
  snapshot: TraceSnapshot,
  options: { initialMs?: number; clock?: Clock } = {},
): Playback {
  const clock = options.clock ?? browserClock;
  const { t, complete } = snapshot;
  const lastMs = t.length ? t[t.length - 1] : 0;

  const [following, setFollowing] = useState(!complete);
  const [requestedMs, setRequestedMs] = useState(() => options.initialMs ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);

  const index = Math.max(0, indexAt(t, following && !complete ? lastMs : requestedMs));
  const cursorMs = t[index] ?? 0;

  // Animation: the precise playhead lives in a ref; state changes only at sample boundaries.
  const head = useRef(cursorMs);
  const latest = useRef({ t, lastMs, speed });
  useEffect(() => {
    latest.current = { t, lastMs, speed };
  });

  useEffect(() => {
    if (!playing) return;
    head.current = cursorMs;
    let previous = clock.now();
    let handle = clock.request(function frame() {
      const now = clock.now();
      const { t: times, lastMs: end, speed: s } = latest.current;
      head.current = Math.min(end, head.current + (now - previous) * s);
      previous = now;
      const ms = times[Math.max(0, indexAt(times, head.current))] ?? 0;
      setRequestedMs((current) => (current === ms ? current : ms));
      if (head.current >= end) {
        setPlaying(false);
        return;
      }
      handle = clock.request(frame);
    });
    return () => clock.cancel(handle);
    // Restart only when playback starts or stops; speed and data are read from `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, clock]);

  const seek = useCallback(
    (ms: number) => {
      setPlaying(false);
      setFollowing(false);
      setRequestedMs(Math.max(0, Math.min(lastMs, ms)));
    },
    [lastMs],
  );

  const stepSamples = useCallback(
    (n: number) => {
      const k = Math.max(0, Math.min(t.length - 1, index + n));
      seek(t[k] ?? 0);
    },
    [index, seek, t],
  );

  const play = useCallback(() => {
    if (t.length < 2) return;
    // From the end, play starts again from the beginning.
    if (cursorMs >= lastMs) setRequestedMs(0);
    else setRequestedMs(cursorMs);
    setFollowing(false);
    setPlaying(true);
  }, [cursorMs, lastMs, t.length]);
  const pause = useCallback(() => setPlaying(false), []);
  const toggle = useCallback(() => (playing ? pause() : play()), [pause, play, playing]);
  const follow = useCallback(() => {
    setPlaying(false);
    setFollowing(true);
  }, []);

  return {
    cursorMs,
    cursorIndex: index,
    playing,
    speed,
    following: following && !complete,
    play,
    pause,
    toggle,
    seek,
    stepSamples,
    setSpeed,
    follow,
  };
}

/**
 * Playback keys shared by the trace and the time slider (design spec §7): Space plays or pauses,
 * arrows move one sample, Shift+arrows one second, Home and End go to the ends.
 * Returns true when the key was handled.
 */
export function handlePlaybackKey(
  event: KeyboardEvent,
  playback: Playback,
  snapshot: Pick<TraceSnapshot, "t">,
): boolean {
  const { t } = snapshot;
  const last = t.length ? t[t.length - 1] : 0;
  switch (event.key) {
    case " ":
      playback.toggle();
      return true;
    case "ArrowLeft":
    case "ArrowRight": {
      const dir = event.key === "ArrowLeft" ? -1 : 1;
      if (event.shiftKey) playback.seek(playback.cursorMs + dir * 1000);
      else playback.stepSamples(dir);
      return true;
    }
    case "Home":
      playback.seek(0);
      return true;
    case "End":
      playback.seek(last);
      return true;
    default:
      return false;
  }
}
