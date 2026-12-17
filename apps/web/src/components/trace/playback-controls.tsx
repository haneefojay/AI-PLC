"use client";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SkipBackIcon,
} from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

import { formatSeconds } from "./trace-math";
import type { TraceSnapshot } from "./trace-store";
import { handlePlaybackKey, SPEEDS, type Playback, type Speed } from "./use-playback";

export interface PlaybackControlsProps {
  playback: Playback;
  snapshot: TraceSnapshot;
  /** Before the controls: the scenario picker on the plant page. */
  leading?: ReactNode;
  /** After the time: the recorded result. */
  trailing?: ReactNode;
  className?: string;
}

/**
 * The playback bar (design spec §11.3): to start, play or pause (the page's one primary button),
 * one step back and forward, speed, the time slider with fault edges marked, and the time.
 * A live trace adds "Follow live" once the user has moved the cursor away from the newest sample.
 */
export function PlaybackControls({
  playback,
  snapshot,
  leading,
  trailing,
  className,
}: PlaybackControlsProps) {
  const last = snapshot.t.length ? snapshot.t[snapshot.t.length - 1] : 0;
  const duration = Math.max(snapshot.durationMs, 1);
  const marks = snapshot.events
    .filter((e) => e.type === "fault_on" || e.type === "fault_off")
    .map((e) => ({
      at: Math.min(1, e.t_ms / duration),
      label: `${e.type === "fault_on" ? "Fault on" : "Fault off"}: ${"fault" in e ? e.fault : ""} at ${formatSeconds(e.t_ms)} s`,
    }));

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // The slider's own arrow keys would step by one sample with Shift for ten; ours are the
    // trace's (one sample, Shift one second), the same everywhere.
    if (e.target instanceof HTMLButtonElement && e.key === " ") return;
    if (handlePlaybackKey(e, playback, snapshot)) e.preventDefault();
  };

  return (
    <div
      role="group"
      aria-label="Playback"
      data-slot="playback-controls"
      className={cn(
        "flex h-10 shrink-0 items-center gap-2 border-t border-border bg-panel px-3",
        className,
      )}
    >
      {leading}
      {leading ? <Divider /> : null}
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="To start (Home)"
        onClick={() => playback.seek(0)}
        disabled={snapshot.t.length === 0}
      >
        <SkipBackIcon aria-hidden="true" />
      </Button>
      <Button
        size="xs"
        variant={playback.playing ? "secondary" : "default"}
        className="min-w-18"
        aria-label={`${playback.playing ? "Pause" : "Play"} (Space)`}
        onClick={playback.toggle}
        disabled={snapshot.t.length < 2}
      >
        {playback.playing ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
        {playback.playing ? "Pause" : "Play"}
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Previous step (←)"
        onClick={() => playback.stepSamples(-1)}
        disabled={playback.cursorIndex <= 0}
      >
        <ChevronLeftIcon aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Next step (→)"
        onClick={() => playback.stepSamples(1)}
        disabled={playback.cursorIndex >= snapshot.t.length - 1}
      >
        <ChevronRightIcon aria-hidden="true" />
      </Button>
      <SpeedPicker speed={playback.speed} onChange={playback.setSpeed} />
      <div className="min-w-24 flex-1" onKeyDown={onKeyDown}>
        <Slider
          aria-label="Time"
          min={0}
          max={Math.max(last, 1)}
          step={snapshot.stepMs}
          value={[playback.cursorMs]}
          onValueChange={([ms]) => playback.seek(ms)}
          valueText={`${formatSeconds(playback.cursorMs)} seconds of ${formatSeconds(snapshot.durationMs)}`}
          marks={marks}
          disabled={snapshot.t.length < 2}
        />
      </div>
      <span
        data-part="time"
        className="min-w-26 text-right font-mono text-code-md whitespace-nowrap tabular-nums"
      >
        <b className="font-semibold">{formatSeconds(playback.cursorMs)}</b> /{" "}
        {formatSeconds(snapshot.durationMs)} s
      </span>
      {!snapshot.complete ? (
        <Button
          variant={playback.following ? "secondary" : "outline"}
          size="xs"
          aria-pressed={playback.following}
          onClick={playback.follow}
        >
          <RadioIcon aria-hidden="true" />
          {playback.following ? "Following live" : "Follow live"}
        </Button>
      ) : null}
      {trailing ? <Divider /> : null}
      {trailing}
    </div>
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-6 w-px shrink-0 bg-border" />;
}

/** Speed as a segmented radio group: arrow keys move between speeds. */
function SpeedPicker({ speed, onChange }: { speed: Speed; onChange: (s: Speed) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = SPEEDS.indexOf(speed);
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? SPEEDS[Math.min(SPEEDS.length - 1, i + 1)]
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? SPEEDS[Math.max(0, i - 1)]
          : null;
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label="Speed"
      onKeyDown={onKeyDown}
      className="inline-flex h-6 shrink-0 overflow-hidden rounded-sm border border-border-strong"
    >
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={s === speed}
          tabIndex={s === speed ? 0 : -1}
          onClick={() => onChange(s)}
          className={cn(
            "border-l border-border px-1.5 font-mono text-code-sm first:border-l-0 focus-visible:-outline-offset-2",
            s === speed ? "bg-sunken font-semibold text-fg" : "text-fg-muted hover:bg-sunken",
          )}
        >
          {s}×
        </button>
      ))}
    </div>
  );
}
