import { describe, expect, it } from "vitest";
import { canStop, missingWiring, statusWarnings, unavailable } from "./policy";

const run = {
  status: "passed",
  program_id: "motor",
  program_sha256: "a".repeat(64),
  scripted: false,
  plant_id: "wastewater-rig",
  verification_level: "reference_plant",
} as const;
describe("deployment eligibility", () => {
  it("requires the exact verified program and a known source", () => {
    expect(unavailable(run)).toBeNull();
    for (const changes of [
      { status: "failed" as const },
      { program_id: null },
      { program_sha256: null },
      { scripted: true },
      { scripted: null },
      { verification_level: "specification" },
      {
        verification_level: "composed_plant",
        plant_id: "composed-01a2b22bb58e7232860aee025a114ec4",
      },
    ]) {
      expect(unavailable({ ...run, ...changes })).toBeTruthy();
    }
    expect(unavailable({ ...run, plant_id: "wastewater-sbr" })).toContain("rig’s process times");
  });
  it("requires wiring for the Mega, including when a profile is incomplete", () => {
    const missing = (type: string) =>
      missingWiring({ profile: { board: { type } }, blank_values: ["ESTOP.pin"] });
    expect(missing("simulated")).toBe(false);
    expect(missing("arduino-mega-2560")).toBe(true);
    expect(missing("unknown")).toBe(true);
  });
  it("keeps stop available until a final state", () => {
    for (const status of ["approved", "requested", "deploying", "running"] as const)
      expect(canStop({ status })).toBe(true);
    for (const status of ["failed", "expired", "stopped"] as const)
      expect(canStop({ status })).toBe(false);
  });
  it("distinguishes a silent worker from board signal loss, a runtime fault and another program", () => {
    const warnings = statusWarnings({
      checked_at: null,
      stale: true,
      runtime: "fault",
      board: "no_signal",
      program: "other",
      runtime_version: null,
      board_type: "simulated",
    });
    expect(warnings).toHaveLength(4);
    expect(warnings.join(" ")).toContain("may still be running");
  });
});
