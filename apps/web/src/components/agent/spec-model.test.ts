import type { IoSpec } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import { CONVEYOR } from "./spec-fixture";
import {
  iecAddress,
  inputRole,
  isConfirmed,
  newPoint,
  parseAddress,
  refusalProblems,
  renameTag,
  specProblems,
  withInputRole,
  withType,
} from "./spec-model";

const edit = (change: (spec: IoSpec) => void): IoSpec => {
  const spec = structuredClone(CONVEYOR);
  change(spec);
  return spec;
};
const paths = (spec: IoSpec, blocks: "save" | "confirm") =>
  specProblems(spec)
    .filter((p) => p.blocks === blocks)
    .map((p) => p.path);

describe("specProblems", () => {
  it("finds nothing wrong with the example", () => expect(specProblems(CONVEYOR)).toEqual([]));

  it("blocks saving what the API's schema refuses, at the cell", () => {
    const spec = edit((s) => {
      s.io[0]!.tag = "start pb";
      s.io[1]!.description = " ";
      s.io[2]!.address = 64;
      s.steps.push("");
    });
    expect(paths(spec, "save")).toEqual([
      "io.0.tag",
      "io.1.description",
      "io.2.address",
      "steps.1",
    ]);
  });

  it("lets a draft be saved but not confirmed while its rows disagree", () => {
    const spec = edit((s) => {
      s.io[1]!.tag = "START";
      s.io[1]!.address = 0;
      delete s.io[1]!.role;
      delete s.io[1]!.active;
      s.interlocks.push({ outputs: ["MOTOR", "PUMP"], reason: "Never both" });
    });
    expect(paths(spec, "save")).toEqual([]);
    expect(paths(spec, "confirm")).toEqual([
      "io.1.tag",
      "io.1.address",
      "io",
      "interlocks.0.outputs",
    ]);
  });
});

describe("addresses", () => {
  it.each([
    ["input", "BOOL", 9, "%IX1.1"],
    ["output", "BOOL", 0, "%QX0.0"],
    ["input", "INT", 3, "%IW3"],
  ] as const)("%s %s %d is %s, both ways", (direction, type, address, text) => {
    expect(iecAddress({ direction, type, address })).toBe(text);
    expect(parseAddress(text.toLowerCase(), { direction, type })).toBe(address);
  });

  it.each(["%QX0.0", "%IX0.8", "%IX8.0", "%IW0", "0"])("refuses %s for a digital input", (text) =>
    expect(parseAddress(text, { direction: "input", type: "BOOL" })).toBeNull(),
  );
});

describe("input role and polarity", () => {
  const start = CONVEYOR.io[0]!;

  it.each([
    ["none", {}],
    ["closed", { active: "low" }],
    ["estop-low", { role: "estop", active: "low" }],
    ["estop-high", { role: "estop", active: "high" }],
  ] as const)("%s, both ways", (role, fields) => {
    const point = withInputRole({ ...start, role: "estop", active: "high" }, role);
    expect(point).toEqual({ ...start, ...fields });
    expect(inputRole(point)).toBe(role);
  });

  it("reads a polarity that is left out as high", () => {
    expect(inputRole({ role: "estop" })).toBe("estop-high");
    expect(inputRole({ active: "high" })).toBe("none");
  });

  it("drops role and polarity when the type changes, at a free address", () => {
    const spec = edit((s) => {
      s.io[0]!.active = "low";
    });
    expect(withType(spec, spec.io[0]!, "INT")).toEqual({
      tag: "START",
      description: "Start",
      direction: "input",
      type: "INT",
      address: 0,
    });
    // As an output it is a new row, which has neither.
    expect(newPoint(spec, "output")).not.toHaveProperty("active");
  });
});

describe("renameTag", () => {
  it("follows the tag through interlocks, checks and scenarios, whole words only", () => {
    const spec = edit((s) => {
      s.interlocks.push({ outputs: ["MOTOR", "START"], reason: "x" });
      s.assertions[0]!.expression = "always(not MOTOR_2 or MOTOR) after START";
    });
    const motor = renameTag(spec, 2, "BELT");
    expect(motor.interlocks[0]!.outputs).toEqual(["BELT", "START"]);
    expect(motor.assertions[0]!.expression).toBe("always(not MOTOR_2 or BELT) after START");
    expect(renameTag(spec, 0, "GO").scenarios[0]!.actions).toEqual([{ at_s: 3, press: "GO" }]);
  });

  it("does not take over the references of another row with the same tag", () => {
    const spec = edit((s) => void (s.io[0]!.tag = "MOTOR"));
    expect(renameTag(spec, 0, "START").assertions).toEqual(spec.assertions);
  });
});

it("adds a point at the first free address", () => {
  expect(newPoint(CONVEYOR, "input")).toMatchObject({ tag: "INPUT_1", address: 2 });
  expect(newPoint(CONVEYOR, "output", "INT")).toMatchObject({ address: 0, type: "INT" });
});

describe("refusalProblems", () => {
  it("uses the API's location", () => {
    const details = [{ location: ["draft", "io", 0, "tag"], message: "bad", type: "pattern" }];
    expect(refusalProblems(CONVEYOR, "Invalid", details)).toEqual([
      { path: "io.0.tag", message: "bad", blocks: "confirm" },
    ]);
  });

  it("finds the checks the bench names, and keeps the rest whole", () => {
    const named = "spec-bench: assertions/A1: unknown signal 'PUMP'";
    expect(refusalProblems(CONVEYOR, named, null)).toEqual([
      { path: "assertions.0.expression", message: "unknown signal 'PUMP'", blocks: "confirm" },
    ]);
    expect(refusalProblems(CONVEYOR, "Script at least one operator action.", null)[0]!.path).toBe(
      "",
    );
  });
});

it("is confirmed only while the draft and the plant are the latest version's", () => {
  const version = { id: "v", spec: CONVEYOR, plant_id: null, created_at: "2026-12-22T09:00:00Z" };
  const reordered = JSON.parse(JSON.stringify(CONVEYOR, Object.keys(CONVEYOR).reverse()));
  expect(isConfirmed({ ...reordered, ...CONVEYOR }, null, [version])).toBe(true);
  expect(isConfirmed(CONVEYOR, "motor-start-stop", [version])).toBe(false);
  expect(isConfirmed(renameTag(CONVEYOR, 2, "BELT"), null, [version])).toBe(false);
  expect(isConfirmed(CONVEYOR, null, [])).toBe(false);
});
