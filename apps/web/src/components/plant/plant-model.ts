import type {
  DiagramItem,
  DiagramSymbol,
  IoPoint,
  PassiveItem,
  PlantComponent,
  PlantFault,
  PlantSpec,
  Scenario,
  TraceEvent,
  TraceSignal,
} from "@aiplc/ts-contracts";

import { formatNumber, formatValue, toEngineering } from "@/components/trace/trace-math";

/** Lookups over a plant definition, built once per definition. */
export interface PlantModel {
  spec: PlantSpec;
  io: ReadonlyMap<string, IoPoint>;
  components: ReadonlyMap<string, PlantComponent>;
  faults: ReadonlyMap<string, PlantFault>;
  /** The E-stop input's tag, if the plant has one. */
  estopTag: string | null;
}

export function plantModel(spec: PlantSpec): PlantModel {
  return {
    spec,
    io: new Map(spec.io.map((p) => [p.tag, p])),
    components: new Map(spec.components.map((c) => [c.id, c])),
    faults: new Map(spec.faults.map((f) => [f.id, f])),
    estopTag: spec.io.find((p) => p.role === "estop")?.tag ?? null,
  };
}

/** Faults active at `ms`, in the order they came on, from the trace's `fault_on`/`fault_off` events. */
export function activeFaultIds(events: readonly TraceEvent[], ms: number): string[] {
  const on: string[] = [];
  for (const e of events) {
    if (e.t_ms > ms) break;
    if (e.type === "fault_on" && !on.includes(e.fault)) on.push(e.fault);
    if (e.type === "fault_off") {
      const i = on.indexOf(e.fault);
      if (i >= 0) on.splice(i, 1);
    }
  }
  return on;
}

/** The I/O tag or component id a fault acts on (an E-stop fault acts on the E-stop input). */
export function faultTarget(fault: PlantFault, model: Pick<PlantModel, "estopTag">): string | null {
  return fault.type === "estop" ? model.estopTag : fault.target;
}

/** The largest value a register carries: what a short circuit reads on an input with no scale. */
const REGISTER_MAX = 32767;

/** What a failed sensor reads, in the input's own unit ("0 %", "1000 NTU"): an end of its scale. */
function failedReading(fault: Extract<PlantFault, { type: "sensor_failure" }>, point?: IoPoint) {
  const [low, high] = point?.scale ? [point.scale.eng_min, point.scale.eng_max] : [0, REGISTER_MAX];
  const value = fault.reads === "low" ? low : high;
  return point?.unit ? `${value} ${point.unit}` : String(value);
}

/** What a fault does, in a few words ("stuck at FALSE", "wire break, reads 0 %"). */
export function faultWords(fault: PlantFault, { io }: Pick<PlantModel, "io">): string {
  switch (fault.type) {
    case "stuck_sensor":
      return `stuck at ${typeof fault.value === "boolean" ? (fault.value ? "TRUE" : "FALSE") : fault.value}`;
    case "sensor_failure":
      return `${fault.reads === "low" ? "wire break" : "short circuit"}, reads ${failedReading(fault, io.get(fault.target))}`;
    case "jammed_actuator":
      return "jammed";
    case "estop":
      return "pressed by the scenario";
  }
}

/** The I/O tags a diagram item stands for: itself, or the tags its component is bound to. */
export function itemTags(ref: string, model: PlantModel): string[] {
  const comp = model.components.get(ref);
  if (comp && "bind" in comp) return Object.values(comp.bind).filter((t): t is string => !!t);
  return model.io.has(ref) ? [ref] : [];
}

/** The fault active at the cursor that acts on this item, if any. */
export function faultForItem(
  ref: string,
  model: PlantModel,
  active: readonly string[],
): PlantFault | undefined {
  const tags = itemTags(ref, model);
  for (const id of active) {
    const fault = model.faults.get(id);
    if (!fault) continue;
    const target = faultTarget(fault, model);
    if (target === ref || (target && tags.includes(target))) return fault;
  }
  return undefined;
}

/** Everything a symbol draws, at the cursor. */
export interface DeviceState {
  ref: string;
  symbol: DiagramSymbol;
  label: string;
  /** The state in words; always shown next to the symbol (never colour alone). */
  words: string;
  /** Energised: running, open, lit. */
  on: boolean;
  /** Pushbuttons and the E-stop, whichever way they are wired. */
  pressed: boolean;
  /** A selector turned away from its FALSE or 0 position. */
  turned?: boolean;
  /** Tank level in % and overflow. */
  levelPct?: number;
  overflow?: boolean;
  /** The I/O tag a switch or sensor writes; shown on a level switch's plate. */
  tag?: string;
  fault?: PlantFault;
  /** What the faulted input should read, from the trace's `actual_signal` (trace-format.md §7). */
  shouldRead?: string;
}

/** Reads a signal's sample; `undefined` when the trace does not carry it. */
export type SampleReader = (name: string, k?: number) => boolean | number | undefined;

export function sampleReader(
  byName: ReadonlyMap<string, TraceSignal>,
  cursor: number,
): SampleReader {
  return (name, k = cursor) => byName.get(name)?.values[k];
}

const num = (x: boolean | number | undefined) => Number(x ?? 0);

/** Normally closed wiring (`active: low`) reads FALSE while pressed (plant-format.md §2). */
export function isPressed(point: Pick<IoPoint, "active"> | undefined, value: boolean): boolean {
  return point?.active === "low" ? !value : value;
}

/** One diagram item's state at sample `k`. */
export function deviceState(
  item: DiagramItem,
  model: PlantModel,
  byName: ReadonlyMap<string, TraceSignal>,
  k: number,
  active: readonly string[],
): DeviceState {
  const read = sampleReader(byName, k);
  const comp = model.components.get(item.ref);
  const label = item.label || comp?.name || item.ref;
  const fault = faultForItem(item.ref, model, active);
  const base = { ref: item.ref, symbol: item.symbol, label, on: false, pressed: false, fault };

  switch (item.symbol) {
    case "tank":
    case "settling_tank": {
      const pct = num(read(`${item.ref}.level_pct`));
      const litres = num(read(`${item.ref}.level_l`));
      const overflow = Boolean(read(`${item.ref}.overflow`));
      let words = overflow
        ? `${pct.toFixed(0)} % · overflow`
        : `${formatNumber(pct, "%")} · ${formatNumber(litres, "L")}`;
      if (item.symbol === "settling_tank") {
        words += ` · ${formatNumber(num(read(`${item.ref}.turbidity_ntu`)), "NTU")}`;
      }
      return { ...base, words, levelPct: pct, overflow };
    }
    case "valve": {
      const pos = num(read(`${item.ref}.position`));
      const prev = num(read(`${item.ref}.position`, Math.max(0, k - 1)));
      const flow = num(read(`${item.ref}.flow_lps`));
      let words =
        pos >= 0.999
          ? "open"
          : pos <= 0.001
            ? "closed"
            : `${pos >= prev ? "opening" : "closing"} ${(pos * 100).toFixed(0)} %`;
      if (flow > 0) words += ` · ${formatNumber(flow, "L/s")}`;
      return { ...base, words, on: pos > 0.001 };
    }
    case "pump":
    case "air_pump":
    case "motor": {
      const running = Boolean(read(`${item.ref}.running`));
      const flow = item.symbol === "pump" ? num(read(`${item.ref}.flow_lps`)) : 0;
      const words = running
        ? flow > 0
          ? `running · ${formatNumber(flow, "L/s")}`
          : "running"
        : "off";
      return { ...base, words, on: running };
    }
    case "level_switch": {
      const tag = comp && "bind" in comp && "output" in comp.bind ? comp.bind.output : item.ref;
      const reads = Boolean(read(tag));
      return {
        ...base,
        words: `reads ${reads ? "TRUE" : "FALSE"}`,
        tag,
        shouldRead: shouldRead(tag, byName, k, fault),
      };
    }
    case "level_sensor":
    case "turbidity_sensor": {
      const tag = comp && "bind" in comp && "output" in comp.bind ? comp.bind.output : item.ref;
      const point = model.io.get(tag);
      const raw = read(tag);
      // Under a fault the PLC's reading is the story, so show the register as the PLC sees it.
      const words = fault
        ? formatValue({ name: tag, type: "INT", unit: point?.unit ?? null }, raw, model)
        : point?.scale && raw !== undefined
          ? formatNumber(toEngineering(point, Number(raw)), point.unit)
          : item.symbol === "level_sensor"
            ? formatNumber(num(read(`${item.ref}.reading_pct`)), "%")
            : formatNumber(num(read(`${item.ref}.reading_ntu`)), "NTU");
      return { ...base, words, tag, shouldRead: shouldRead(tag, byName, k, fault) };
    }
    case "pushbutton": {
      const pressed = isPressed(model.io.get(item.ref), Boolean(read(item.ref)));
      return { ...base, words: pressed ? "pressed" : "released", pressed };
    }
    case "selector": {
      // What each position means is the plant's business, so show the value it gives the PLC.
      const value = read(item.ref);
      const point = model.io.get(item.ref);
      const words = formatValue(
        { name: item.ref, type: point?.type ?? "BOOL", unit: point?.unit ?? null },
        value,
        model,
      );
      return { ...base, words, turned: Boolean(value) };
    }
    case "estop": {
      const pressed = isPressed(model.io.get(item.ref), Boolean(read(item.ref)));
      return { ...base, words: pressed ? "PRESSED" : "released", pressed };
    }
    case "lamp": {
      const on = Boolean(read(item.ref));
      return { ...base, words: on ? "on" : "off", on };
    }
  }
}

/**
 * "should read TRUE": only when the faulted tag's trace signal names an `actual_signal` and the
 * two differ at the cursor. Never derived from the plant's bindings (trace-format.md §7).
 */
function shouldRead(
  tag: string,
  byName: ReadonlyMap<string, TraceSignal>,
  k: number,
  fault: PlantFault | undefined,
): string | undefined {
  const signal = byName.get(tag);
  if (!fault || !signal?.actual_signal) return undefined;
  const actual = byName.get(signal.actual_signal)?.values[k];
  const reads = signal.values[k];
  if (actual === undefined || Boolean(actual) === Boolean(reads)) return undefined;
  return actual ? "TRUE" : "FALSE";
}

/** Passive items are drawn only: they never get a `DeviceState` (plant-format.md §8). */
export function isPassive(item: DiagramItem | PassiveItem): item is PassiveItem {
  return "passive" in item;
}

/** The label of a passive item, which always says that it is not simulated. */
export function passiveLabel({ label }: Pick<PassiveItem, "label">): string {
  return /not simulated/i.test(label) ? label : `${label}, not simulated`;
}

/** Every device's state at the cursor, in diagram order. */
export function deviceStates(
  model: PlantModel,
  byName: ReadonlyMap<string, TraceSignal>,
  k: number,
  active: readonly string[],
): DeviceState[] {
  return (model.spec.diagram?.items ?? []).flatMap((item) =>
    isPassive(item) ? [] : [deviceState(item, model, byName, k, active)],
  );
}

/**
 * The plant drawing's text equivalent: every device and its state, faults included, then what is
 * only drawn.
 */
export function plantDescription(
  plant: PlantModel,
  seconds: string,
  states: readonly DeviceState[],
): string {
  const parts = states.map((s) => {
    let text = `${s.label} ${s.words}`;
    if (s.fault) text += `, fault injected: ${faultWords(s.fault, plant)}`;
    if (s.shouldRead) text += `, should read ${s.shouldRead}`;
    return text;
  });
  for (const item of plant.spec.diagram?.items ?? []) {
    if (isPassive(item)) parts.push(passiveLabel(item));
  }
  return `${plant.spec.name} at ${seconds} s: ${parts.join("; ")}.`;
}

/** Where a scenario starts when that is not the plant's rest state (plant-format.md §6). */
export function startText({ initial }: Pick<Scenario, "initial">): string | null {
  const parts = [
    ...Object.entries(initial?.inputs ?? {}).map(([tag, value]) => `${tag} = ${String(value)}`),
    ...Object.entries(initial?.levels_l ?? {}).map(([tank, litres]) => `${tank} at ${litres} L`),
  ];
  return parts.length ? parts.join(", ") : null;
}
