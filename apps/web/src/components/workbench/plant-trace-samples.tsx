"use client";

import type {
  DiagramItem,
  DiagramSymbol,
  PlantDetail,
  PlantFault,
  PlantSpec,
  Trace,
} from "@aiplc/ts-contracts";
import { useMemo } from "react";

// Recorded from the real API (plants.v1, trace.v1); shared with the unit and end-to-end tests.
import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import stuckTrace from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";
import type { DeviceState } from "@/components/plant/plant-model";
import { plantModel } from "@/components/plant/plant-model";
import { PlantView } from "@/components/plant/plant-view";
import {
  FaultFrame,
  isTank,
  itemBox,
  labelRight,
  SymbolLabels,
  SymbolShape,
} from "@/components/plant/symbols";
import { PlaybackControls } from "@/components/trace/playback-controls";
import { signalContext } from "@/components/trace/trace-math";
import { TraceStore, useTraceSnapshot } from "@/components/trace/trace-store";
import { TraceViewer } from "@/components/trace/trace-viewer";
import { usePlayback } from "@/components/trace/use-playback";

const DETAIL = tankDetail as unknown as PlantDetail;
const SPEC: PlantSpec = DETAIL.definition;
const PLANT = plantModel(SPEC);
const STUCK = SPEC.faults.find((f) => f.type === "stuck_sensor") as PlantFault;

/**
 * The stuck-high-switch golden trace with one assertion failure added, so the sample shows a
 * failure window next to the fault, the ghost line, digital and analog rows. The golden program
 * passes every rule; the failure here is sample data only.
 */
const SAMPLE_TRACE: Trace = (() => {
  const trace = structuredClone(stuckTrace) as unknown as Trace;
  const rule = trace.assertions.find((a) => a.id === "A1") ?? trace.assertions[0];
  if (rule) {
    rule.status = "failed";
    rule.failures = [
      { start_ms: 18_000, end_ms: 21_500, message: "Sample failure window (workbench only)." },
    ];
  }
  return trace;
})();

interface SymbolSample {
  symbol: DiagramSymbol;
  caption: string;
  state: Partial<DeviceState>;
}

/** Every diagram symbol in every state it can draw (design spec §11.4). */
const SYMBOL_SAMPLES: SymbolSample[] = [
  {
    symbol: "tank",
    caption: "Tank, filling",
    state: { levelPct: 57.6, words: "57.6 % · 172.8 L" },
  },
  {
    symbol: "tank",
    caption: "Tank, overflow",
    state: { levelPct: 100, overflow: true, words: "100 % · overflow" },
  },
  {
    symbol: "settling_tank",
    caption: "Settling tank",
    state: { levelPct: 65, words: "65.0 % · 6.5 L · 182 NTU" },
  },
  {
    symbol: "settling_tank",
    caption: "Settling tank, overflow",
    state: { levelPct: 100, overflow: true, words: "100 % · overflow · 400 NTU" },
  },
  { symbol: "pump", caption: "Pump, off", state: { words: "off" } },
  { symbol: "pump", caption: "Pump, running", state: { on: true, words: "running · 8.0 L/s" } },
  { symbol: "air_pump", caption: "Air pump, off", state: { words: "off" } },
  { symbol: "air_pump", caption: "Air pump, running", state: { on: true, words: "running" } },
  { symbol: "valve", caption: "Valve, closed", state: { words: "closed" } },
  { symbol: "valve", caption: "Valve, travelling", state: { on: true, words: "opening 40 %" } },
  { symbol: "valve", caption: "Valve, open", state: { on: true, words: "open · 6.0 L/s" } },
  { symbol: "motor", caption: "Motor, off", state: { words: "off" } },
  { symbol: "motor", caption: "Motor, running", state: { on: true, words: "running" } },
  { symbol: "lamp", caption: "Lamp, off", state: { words: "off" } },
  { symbol: "lamp", caption: "Lamp, on", state: { on: true, words: "on" } },
  {
    symbol: "level_switch",
    caption: "Level switch",
    state: { tag: "LS_HIGH", words: "reads TRUE" },
  },
  {
    symbol: "level_switch",
    caption: "Level switch, fault injected",
    state: { tag: "LS_HIGH", words: "reads FALSE", fault: STUCK, shouldRead: "TRUE" },
  },
  { symbol: "level_sensor", caption: "Level sensor", state: { tag: "LEVEL", words: "57.5 %" } },
  {
    symbol: "turbidity_sensor",
    caption: "Turbidity sensor",
    state: { tag: "TURBIDITY", words: "42.0 NTU" },
  },
  { symbol: "pushbutton", caption: "Pushbutton, released", state: { words: "released" } },
  {
    symbol: "pushbutton",
    caption: "Pushbutton, pressed",
    state: { pressed: true, words: "pressed" },
  },
  { symbol: "selector", caption: "Selector, FALSE", state: { words: "FALSE" } },
  { symbol: "selector", caption: "Selector, TRUE", state: { turned: true, words: "TRUE" } },
  { symbol: "estop", caption: "E-stop, released", state: { words: "released" } },
  { symbol: "estop", caption: "E-stop, pressed", state: { pressed: true, words: "PRESSED" } },
];

/** Space around each sample for its side labels and fault text. */
const PAD = { left: 12, top: 18, right: 150, bottom: 64 };

export function SymbolGallery() {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
      {SYMBOL_SAMPLES.map((sample) => (
        <li
          key={sample.caption}
          className="flex flex-col items-start gap-1 rounded border border-border bg-panel p-2"
        >
          <span className="text-label-md text-fg-muted">{sample.caption}</span>
          <SymbolSampleSvg sample={sample} />
        </li>
      ))}
    </ul>
  );
}

function SymbolSampleSvg({ sample }: { sample: SymbolSample }) {
  const ref = isTank(sample.symbol) ? "T1" : "X1";
  const item: DiagramItem = {
    ref,
    symbol: sample.symbol,
    x: PAD.left,
    y: PAD.top,
    label: "Device",
  };
  const state: DeviceState = {
    ref,
    symbol: sample.symbol,
    label: "Device",
    words: "",
    on: false,
    pressed: false,
    ...sample.state,
  };
  const box = itemBox(item, state.tag);
  const width = PAD.left + box.w + PAD.right;
  const height = PAD.top + box.h + PAD.bottom;
  return (
    <svg
      role="img"
      aria-label={`${sample.caption}: ${state.words}`}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="h-auto max-w-full text-body-sm"
    >
      <SymbolShape item={item} state={state} box={box} spec={SPEC} />
      <SymbolLabels item={item} state={state} box={box} name="Feed tank" />
      <FaultFrame
        item={item}
        state={state}
        box={box}
        labelEnd={labelRight(item, state, box)}
        plant={PLANT}
      />
    </svg>
  );
}

/** Plant view, trace viewer and playback on one shared clock, as on `/plants/[id]`. */
export function TracePlaybackSample() {
  const plant = PLANT;
  const context = useMemo(() => signalContext(SPEC.io, SPEC.components), []);
  const store = useMemo(() => TraceStore.fromTrace(SAMPLE_TRACE), []);
  const snapshot = useTraceSnapshot(store);
  const playback = usePlayback(snapshot, { initialMs: 19_000 });

  return (
    <div className="flex flex-col overflow-hidden rounded border border-border bg-panel">
      <PlaybackControls playback={playback} snapshot={snapshot} />
      <div className="flex min-h-0 flex-col gap-0 border-t border-border lg:flex-row">
        <div className="h-[380px] shrink-0 p-1.5 lg:w-[440px] lg:border-r lg:border-border">
          <PlantView plant={plant} snapshot={snapshot} cursorMs={playback.cursorMs} />
        </div>
        <div className="flex h-[380px] min-w-0 flex-1 flex-col">
          <TraceViewer
            snapshot={snapshot}
            playback={playback}
            context={context}
            className="flex-1"
          />
        </div>
      </div>
    </div>
  );
}
