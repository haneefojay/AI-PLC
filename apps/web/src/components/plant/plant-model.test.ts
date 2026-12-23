import type { PlantFault, PlantSpec, Trace, TraceSignal } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import motorDetail from "../../../e2e/fixtures/plants/motor-start-stop.json";
import motorFeedback from "../../../e2e/fixtures/plants/motor-start-stop.feedback-lost.trace.json";
import tankDetail from "../../../e2e/fixtures/plants/tank-fill-drain.json";
import tankEstop from "../../../e2e/fixtures/plants/tank-fill-drain.estop-mid-fill.trace.json";
import tankNormal from "../../../e2e/fixtures/plants/tank-fill-drain.normal.trace.json";
import tankSensor from "../../../e2e/fixtures/plants/tank-fill-drain.sensor-failure.trace.json";
import tankStuck from "../../../e2e/fixtures/plants/tank-fill-drain.stuck-high-switch.trace.json";

import { indexAt } from "@/components/trace/trace-math";

import {
  activeFaultIds,
  deviceStates,
  faultForItem,
  faultTarget,
  faultWords,
  plantDescription,
  plantModel,
} from "./plant-model";
import { SETTLING, settlingTrace } from "./settling-fixture";

const TANK = plantModel(tankDetail.definition as PlantSpec);
const MOTOR = plantModel(motorDetail.definition as PlantSpec);
const SETTLE = plantModel(SETTLING);

/** Every diagram item's state in a trace at `seconds`. */
function statesAt(plant: typeof TANK, trace: Trace, seconds: number) {
  const k = indexAt(trace.t_ms, seconds * 1000);
  const byName = new Map(trace.signals.map((s) => [s.name, s]));
  const active = activeFaultIds(trace.events, trace.t_ms[k]);
  return new Map(deviceStates(plant, byName, k, active).map((s) => [s.ref, s]));
}

describe("activeFaultIds", () => {
  it("follows fault_on and fault_off events", () => {
    const events = (tankEstop as Trace).events;
    const on = events.find((e) => e.type === "fault_on")!;
    const off = events.find((e) => e.type === "fault_off")!;
    expect(activeFaultIds(events, on.t_ms - 1)).toEqual([]);
    expect(activeFaultIds(events, on.t_ms)).toEqual(["estop-mid-fill"]);
    expect(activeFaultIds(events, off.t_ms)).toEqual([]);
  });

  it("keeps a fault with no end on to the end of the run", () => {
    const trace = tankStuck as Trace;
    expect(activeFaultIds(trace.events, trace.duration_ms)).toEqual(["stuck-high-switch"]);
  });
});

describe("fault targets", () => {
  it("maps each fault to the device it acts on", () => {
    expect(faultTarget(TANK.faults.get("estop-mid-fill")!, TANK)).toBe("ESTOP");
    const stuck = ["stuck-high-switch"];
    expect(faultForItem("LSH", TANK, stuck)?.id).toBe("stuck-high-switch");
    expect(faultForItem("LSL", TANK, stuck)).toBeUndefined();
    expect(faultForItem("T1", TANK, stuck)).toBeUndefined();
    expect(faultForItem("LT1", TANK, ["level-transmitter-failure"])?.type).toBe("sensor_failure");
    expect(faultForItem("ESTOP", TANK, ["estop-mid-fill"])?.type).toBe("estop");
  });

  it("marks a drive whose component or bound input is faulted", () => {
    for (const fault of MOTOR.spec.faults) {
      expect(
        faultForItem("M1", MOTOR, [fault.id]) ?? faultForItem("ESTOP", MOTOR, [fault.id]),
      ).toBeDefined();
    }
  });

  it("describes each kind of fault in a few words", () => {
    const words = TANK.spec.faults.map((f) => faultWords(f, TANK));
    expect(words).toContain("stuck at FALSE");
    expect(words).toContain("wire break, reads 0 %");
    expect(words).toContain("pressed by the scenario");
    expect(MOTOR.spec.faults.map((f) => faultWords(f, MOTOR))).toContain("jammed");
  });

  it("says what a failed sensor reads in its own unit, from the I/O point's scale", () => {
    expect(SETTLING.faults.map((f) => faultWords(f, SETTLE))).toEqual([
      "wire break, reads 0 NTU",
      "short circuit, reads 1000 NTU",
    ]);
    const fault = (reads: "low" | "high") =>
      ({ id: "f", type: "sensor_failure", description: "", at_s: 0, target: "X", reads }) as const;
    const on = (more: object): Pick<typeof TANK, "io"> => ({
      io: new Map([["X", { ...TANK.io.get("LEVEL")!, tag: "X", ...more }]]),
    });
    const live = on({ scale: { raw_min: 4000, raw_max: 20000, eng_min: -10, eng_max: 50 } });
    expect(faultWords(fault("low"), live)).toBe("wire break, reads -10 %");
    expect(faultWords(fault("high"), live)).toBe("short circuit, reads 50 %");
    // The ends of the scale as written, never the noise of calculating them (0.6000000000000001).
    const vacuum = on({
      unit: "bar",
      scale: { raw_min: 0, raw_max: 1000, eng_min: -1, eng_max: 0.6 },
    });
    expect(faultWords(fault("low"), vacuum)).toBe("wire break, reads -1 bar");
    expect(faultWords(fault("high"), vacuum)).toBe("short circuit, reads 0.6 bar");
    // Without a scale the register itself is all there is (it holds up to 32767).
    const raw = on({ scale: null, unit: null });
    expect(faultWords(fault("low"), raw)).toBe("wire break, reads 0");
    expect(faultWords(fault("high") as PlantFault, raw)).toBe("short circuit, reads 32767");
  });
});

describe("deviceStates", () => {
  it("shows the tank, valve and pump as the trace has them", () => {
    const trace = tankNormal as Trace;
    const k = indexAt(trace.t_ms, 8400);
    const s = statesAt(TANK, trace, 8.4);
    const pct = trace.signals.find((x) => x.name === "T1.level_pct")!.values[k] as number;
    expect(s.get("T1")!.levelPct).toBe(pct);
    expect(s.get("T1")!.words).toBe(
      `${pct.toFixed(1)} % · ${(trace.signals.find((x) => x.name === "T1.level_l")!.values[k] as number).toFixed(1)} L`,
    );
    expect(s.get("V1")!.on).toBe(true);
    expect(s.get("V1")!.words).toMatch(/^open · \d+\.\d L\/s$/);
    expect(s.get("P1")!.words).toBe("off");
    expect(s.get("LSH")!.words).toBe("reads FALSE");
    expect(s.get("LSH")!.shouldRead).toBeUndefined();
    expect(s.get("START_PB")!.words).toBe("released");
    expect(s.get("ESTOP")!.words).toBe("released");
    expect(s.get("ALARM")!.words).toBe("off");
  });

  it("reads an active-low E-stop as pressed when its input is FALSE", () => {
    const s = statesAt(TANK, tankEstop as Trace, 6.5);
    expect(s.get("ESTOP")!.pressed).toBe(true);
    expect(s.get("ESTOP")!.words).toBe("PRESSED");
    expect(s.get("ESTOP")!.fault?.id).toBe("estop-mid-fill");
  });

  it("says what a stuck switch should read only from the trace's actual_signal", () => {
    const trace = tankStuck as Trace;
    const before = statesAt(TANK, trace, 5);
    expect(before.get("LSH")!.fault?.id).toBe("stuck-high-switch");
    expect(before.get("LSH")!.shouldRead).toBeUndefined(); // the switch is not reached yet
    const after = statesAt(TANK, trace, 13.5);
    expect(after.get("LSH")!.words).toBe("reads FALSE");
    expect(after.get("LSH")!.shouldRead).toBe("TRUE");

    // Without actual_signal there is nothing to say, whatever the bindings are.
    const stripped = {
      ...trace,
      signals: trace.signals.map((x): TraceSignal => ({ ...x, actual_signal: null })),
    };
    expect(statesAt(TANK, stripped, 13.5).get("LSH")!.shouldRead).toBeUndefined();
  });

  it("shows a failed sensor's register as the PLC reads it", () => {
    const s = statesAt(TANK, tankSensor as Trace, 9);
    expect(s.get("LT1")!.fault?.type).toBe("sensor_failure");
    expect(s.get("LT1")!.words).toBe("0 · 0.0 %");
  });

  it("covers every item of both plants", () => {
    expect(statesAt(MOTOR, motorFeedback as Trace, 4).size).toBe(MOTOR.spec.diagram!.items.length);
    expect(statesAt(TANK, tankNormal as Trace, 0).size).toBe(TANK.spec.diagram!.items.length);
  });
});

describe("settling plant (plant-format.md, B7)", () => {
  const at = (patch = {}, fault?: string) =>
    statesAt(SETTLE, settlingTrace(patch, fault ? [{ t_ms: 0, type: "fault_on", fault }] : []), 0);

  it("shows a settling tank's level, litres and turbidity", () => {
    expect(at().get("T2")).toMatchObject({
      words: "65.0 % · 6.5 L · 182 NTU",
      levelPct: 65,
      overflow: false,
    });
    const full = at({ "T2.level_pct": 100, "T2.overflow": true, "T2.turbidity_ntu": 42.04 });
    expect(full.get("T2")).toMatchObject({
      words: "100 % · overflow · 42.0 NTU",
      overflow: true,
    });
  });

  it("shows the air pump running or off, with no flow", () => {
    expect(at().get("AP1")).toMatchObject({ words: "off", on: false });
    expect(at({ "AP1.running": true }).get("AP1")).toMatchObject({ words: "running", on: true });
  });

  it("shows a valve that drains a tank like any other", () => {
    const open = at({ "V1.position": 1, "V1.flow_lps": 0.5 });
    expect(open.get("V1")).toMatchObject({ words: "open · 0.5 L/s", on: true });
  });

  it("reads the turbidity sensor in NTU, and as the PLC does under a fault", () => {
    expect(at().get("TU1")).toMatchObject({ words: "182 NTU", tag: "TURBIDITY" });
    const high = at({ TURBIDITY: 10000 }, "reads-high").get("TU1")!;
    expect(high.words).toBe("10000 · 1000 NTU");
    expect(high.fault?.id).toBe("reads-high");
  });

  it("falls back to the sensor's own reading when the trace has no register", () => {
    const trace = settlingTrace({ "TU1.reading_ntu": 42 });
    trace.signals = trace.signals.filter((s) => s.name !== "TURBIDITY");
    expect(statesAt(SETTLE, trace, 0).get("TU1")!.words).toBe("42.0 NTU");
  });

  it("reads a normally closed pushbutton as pressed when its input is FALSE", () => {
    expect(at().get("STOP_PB")).toMatchObject({ words: "released", pressed: false });
    expect(at({ STOP_PB: false }).get("STOP_PB")).toMatchObject({
      words: "pressed",
      pressed: true,
    });
  });

  it("shows a selector's value, never pressed or released", () => {
    expect(at().get("MODE_SEL")).toMatchObject({ words: "FALSE", pressed: false, turned: false });
    expect(at({ MODE_SEL: true }).get("MODE_SEL")).toMatchObject({
      words: "TRUE",
      pressed: false,
      turned: true,
    });
  });
});

describe("plantDescription (text equivalent)", () => {
  it("lists every device, its state and any fault", () => {
    const states = [...statesAt(TANK, tankStuck as Trace, 13.5).values()];
    const text = plantDescription(TANK, "13.50", states);
    expect(text).toMatch(/^Tank fill and drain at 13.50 s: /);
    expect(text).toContain("LS high reads FALSE, fault injected: stuck at FALSE, should read TRUE");
    expect(text).toContain("Drain pump off");
    expect(text.split("; ")).toHaveLength(states.length);
  });

  it("names a failed turbidity sensor's reading in NTU", () => {
    const trace = settlingTrace({ TURBIDITY: 0 }, [
      { t_ms: 0, type: "fault_on", fault: "reads-low" },
    ]);
    const text = plantDescription(SETTLE, "0.00", [...statesAt(SETTLE, trace, 0).values()]);
    expect(text).toContain("Turbidity 0 · 0.0 NTU, fault injected: wire break, reads 0 NTU");
    expect(text).toContain("Mode FALSE");
  });
});
