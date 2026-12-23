import type { IoPoint, PlantSpec, Trace, TraceEvent, TraceSignal } from "@aiplc/ts-contracts";

/** A small plant with what plant-format.md added in B7: a settling tank, its air pump, sensor and
 *  sludge valve, a normally closed STOP and a selector. For tests; no real plant or trace. */
const point = (
  p: Pick<IoPoint, "tag" | "type" | "direction" | "address"> & Partial<IoPoint>,
): IoPoint => ({
  description: p.tag,
  table:
    p.type === "INT"
      ? p.direction === "input"
        ? "input_registers"
        : "holding_registers"
      : p.direction === "input"
        ? "discrete_inputs"
        : "coils",
  iec_location: "%IX0.0",
  ...p,
});
const input = (tag: string, address: number, more: Partial<IoPoint> = {}) =>
  point({ tag, type: "BOOL", direction: "input", address, ...more });
const output = (tag: string, address: number) =>
  point({ tag, type: "BOOL", direction: "output", address, class: "actuator" });

const float = (id: string, tag: string, at_pct: number, true_when: "above" | "below") => ({
  id,
  type: "level_switch" as const,
  params: { tank: "T2", at_pct, true_when, hysteresis_pct: 5 },
  bind: { output: tag },
});

export const SETTLING: PlantSpec = {
  version: 1,
  id: "settling",
  name: "Settling",
  description: "A settling tank.",
  timing: { step_ms: 50, scan_ms: 20, poll_ms: 20, startup_s: 2 },
  io: [
    input("START_PB", 0),
    input("STOP_PB", 1, { active: "low" }),
    input("ESTOP", 2, { role: "estop", active: "low" }),
    input("MODE_SEL", 3),
    input("T2_LOW", 4),
    input("T2_HIGH", 5),
    input("T2_OVERFLOW", 6),
    point({
      tag: "TURBIDITY",
      type: "INT",
      direction: "input",
      address: 0,
      unit: "NTU",
      scale: { raw_min: 0, raw_max: 10000, eng_min: 0, eng_max: 1000 },
    }),
    output("AIR_PUMP", 0),
    output("SLUDGE_VALVE", 1),
  ],
  components: [
    {
      id: "T2",
      type: "settling_tank",
      name: "Reactor",
      params: {
        capacity_l: 10,
        initial_l: 1,
        inflow_lps: 0,
        outflow_lps: 0,
        mixed_ntu: 400,
        clear_ntu: 10,
        settle_tau_s: 1.5,
        mix_tau_s: 0.5,
      },
    },
    {
      id: "AP1",
      type: "air_pump",
      params: { tank: "T2", feedback_delay_s: 0.2 },
      bind: { command: "AIR_PUMP" },
    },
    {
      id: "V1",
      type: "valve",
      params: { flow_lps: 0.5, tank: null, from: "T2", travel_s: 0 },
      bind: { command: "SLUDGE_VALVE" },
    },
    float("LSL", "T2_LOW", 20, "below"),
    float("LSH", "T2_HIGH", 70, "above"),
    float("LSHH", "T2_OVERFLOW", 85, "above"),
    {
      id: "TU1",
      type: "turbidity_sensor",
      params: { tank: "T2", noise_ntu: 0 },
      bind: { output: "TURBIDITY" },
    },
  ],
  interlocks: [],
  faults: [
    {
      id: "reads-low",
      type: "sensor_failure",
      description: "Low",
      at_s: 0,
      target: "TURBIDITY",
      reads: "low",
    },
    {
      id: "reads-high",
      type: "sensor_failure",
      description: "High",
      at_s: 0,
      target: "TURBIDITY",
      reads: "high",
    },
  ],
  scenarios: [
    { id: "plain", description: "One cycle.", duration_s: 10, faults: [], actions: [] },
    {
      id: "auto",
      description: "Powered up in auto.",
      duration_s: 10,
      faults: ["reads-high"],
      initial: { inputs: { MODE_SEL: true }, levels_l: { T2: 6.5 } },
      actions: [{ at_s: 5, press: "STOP_PB", hold_s: 0.5 }],
    },
  ],
  assertions: [],
  diagram: {
    width: 400,
    height: 300,
    items: [
      { ref: "T2", symbol: "settling_tank", x: 100, y: 0 },
      { ref: "AP1", symbol: "air_pump", x: 130, y: 172, label: "Air pump" },
      { ref: "V1", symbol: "valve", x: 200, y: 180, label: "Sludge valve" },
      { ref: "LSHH", symbol: "level_switch", x: 240, y: 20, label: "T2 overflow" },
      { ref: "TU1", symbol: "turbidity_sensor", x: 240, y: 60, label: "Turbidity" },
      { ref: "STOP_PB", symbol: "pushbutton", x: 0, y: 250, label: "Stop" },
      { ref: "MODE_SEL", symbol: "selector", x: 140, y: 250, label: "Mode" },
      { ref: "ESTOP", symbol: "estop", x: 280, y: 250, label: "E-stop" },
    ],
    links: [
      { from: "AP1", to: "T2", kind: "pipe" },
      { from: "T2", to: "V1", kind: "pipe" },
    ],
  },
};

/** One sample of every signal the drawing reads; `patch` replaces values. */
export function settlingTrace(
  patch: Record<string, boolean | number> = {},
  events: TraceEvent[] = [],
): Trace {
  const values: Record<string, boolean | number> = {
    START_PB: false,
    STOP_PB: true,
    ESTOP: true,
    MODE_SEL: false,
    T2_LOW: false,
    T2_HIGH: false,
    T2_OVERFLOW: false,
    TURBIDITY: 1820,
    AIR_PUMP: false,
    SLUDGE_VALVE: false,
    "T2.level_l": 6.5,
    "T2.level_pct": 65,
    "T2.overflow": false,
    "T2.turbidity_ntu": 182.4,
    "AP1.running": false,
    "V1.position": 0,
    "V1.flow_lps": 0,
    ...patch,
  };
  const units: Record<string, string> = { level_l: "L", level_pct: "%", turbidity_ntu: "NTU" };
  const signals = Object.entries(values).map(([name, value]): TraceSignal => {
    const io = SETTLING.io.find((p) => p.tag === name);
    return {
      name,
      kind: io?.direction ?? "state",
      type: io?.type ?? (typeof value === "boolean" ? "BOOL" : "REAL"),
      source: "plant",
      iec_location: io?.iec_location ?? null,
      unit: io ? (io.unit ?? null) : (units[name.split(".")[1]!] ?? null),
      faulted: false,
      actual_signal: null,
      values: [value, value],
    };
  });
  return {
    version: 1,
    plant: { id: SETTLING.id, version: "sha256:0" },
    scenario: "plain",
    faults: [],
    step_ms: 50,
    duration_ms: 10_000,
    t_ms: [0, 50],
    signals,
    events,
    assertions: [],
    outcome: "passed",
  } as unknown as Trace;
}
