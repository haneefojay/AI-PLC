import type { LadderModel } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import {
  changedLines,
  countEdits,
  editedElements,
  faultsOf,
  parseCount,
  parseTime,
  rungsWithTime,
  setComment,
  setContact,
  setPreset,
  setTime,
  timeLine,
  timeText,
} from "./ladder-edit";

const model: LadderModel = {
  version: 1,
  name: "mixer",
  io: [{ tag: "START", type: "BOOL", direction: "input", address: 0 }],
  variables: [],
  times: [],
  rungs: [
    {
      id: "start",
      kind: "logic",
      comment: "Start",
      logic: {
        type: "series",
        items: [
          { type: "no", tag: "START" },
          {
            type: "parallel",
            items: [
              { type: "nc", tag: "STOP" },
              { type: "compare", op: ">", left: "LEVEL", right: 5 },
            ],
          },
        ],
      },
      block: { type: "ton", name: "T1", preset_ms: 2000 },
      outputs: [{ type: "coil", tag: "MOTOR" }],
    },
    {
      id: "count",
      kind: "logic",
      comment: "Count",
      logic: { type: "no", tag: "START" },
      block: { type: "ctu", name: "C1", preset: 5, reset: { type: "no", tag: "STOP" } },
      outputs: [],
    },
  ],
} as unknown as LadderModel;

describe("edits", () => {
  it("changes one contact, wherever it is, and nothing else", () => {
    const nested = setContact(model, "start", "logic.items[1].items[0]", "no");
    expect(editedElements(model, nested)).toEqual(
      new Map([["start", ["logic.items[1].items[0]"]]]),
    );
    const pin = setContact(model, "count", "block.reset", "nc");
    expect(editedElements(model, pin)).toEqual(new Map([["count", ["block.reset"]]]));
    // The saved ladder is not touched, and changing back leaves no edit.
    const back = setContact(nested, "start", "logic.items[1].items[0]", "nc");
    expect(back).toEqual(model);
    expect(editedElements(model, back).size).toBe(0);
  });

  it("does not turn a comparison into a contact", () => {
    expect(setContact(model, "start", "logic.items[1].items[1]", "nc")).toEqual(model);
  });

  it("changes a preset and a comment", () => {
    const next = setComment(setPreset(setPreset(model, "start", 1500), "count", 8), "start", "Go");
    expect(next.rungs[0]).toMatchObject({ comment: "Go", block: { preset_ms: 1500 } });
    expect(next.rungs[1]).toMatchObject({ block: { type: "ctu", preset: 8 } });
    expect(editedElements(model, next)).toEqual(
      new Map([
        ["start", ["", "block"]],
        ["count", ["block"]],
      ]),
    );
  });
});

describe("presets as typed", () => {
  it.each([
    [2000, "2 s"],
    [1500, "1.5 s"],
    [150, "150 ms"],
    [5, "5 ms"],
    [1234, "1234 ms"],
    [90_000, "1.5 min"],
    [86_400_000, "24 h"],
  ])("%d ms is %s, and is read back the same", (ms, text) => {
    expect(timeText(ms)).toBe(text);
    expect(parseTime(text)).toBe(ms);
  });

  it("reads a comma and no space", () => expect(parseTime("1,5s")).toBe(1500));

  it.each(["", "2", "-2 s", "2 days", "0 s", "25 h", "1e3 ms"])("refuses %j", (text) =>
    expect(parseTime(text)).toEqual(expect.any(String)),
  );

  it("reads a count from 1 to an INT", () => {
    expect(parseCount(" 32767 ")).toBe(32_767);
    for (const text of ["0", "1.5", "32768", "x"])
      expect(parseCount(text)).toEqual(expect.any(String));
  });
});

it("puts a problem at its element", () => {
  expect(
    faultsOf(model, [
      { rung: "count", path: "rungs[1].block.preset", message: "Too large" },
      { rung: null, path: "io", message: "No outputs" },
      { path: "x" },
    ]),
  ).toEqual([
    { rung: "count", path: "block", message: "Too large" },
    { rung: null, path: "", message: "No outputs" },
  ]);
});

it("shows a rung's lines as in Changes", () => {
  const before = { source: "a\nb\nc\nd", from: 2, to: 4 };
  const after = { source: "a\nb\nX\nY\nd", from: 2, to: 5 };
  expect(changedLines(before, after)).toEqual([
    { number: 2, text: "b" },
    { number: null, text: "c", change: "removed" },
    { number: 3, text: "X", change: "added" },
    { number: 4, text: "Y", change: "added" },
    { number: 5, text: "d" },
  ]);
  expect(changedLines(before, before).some((line) => line.change)).toBe(false);
});

describe("named times", () => {
  const timed = {
    ...model,
    times: [
      { name: "WAIT_TIME", value_ms: 9000 },
      { name: "HALF_WAY", value_ms: 4000 },
    ],
    rungs: [
      {
        id: "wait",
        kind: "logic",
        comment: "Wait",
        logic: { type: "no", tag: "START" },
        block: { type: "ton", name: "T1", preset_ms: "WAIT_TIME" },
        outputs: [],
      },
      {
        id: "half",
        kind: "logic",
        comment: "Half",
        logic: { type: "compare", op: ">=", left: "T1.ET", right: "HALF_WAY" },
        block: { type: "tof", name: "T2", preset_ms: "WAIT_TIME" },
        outputs: [],
      },
    ],
  } as unknown as LadderModel;

  it("marks every element that uses the time, and counts one edit", () => {
    const next = setTime(timed, "WAIT_TIME", 180_000);
    expect(next.rungs).toEqual(timed.rungs);
    expect(editedElements(timed, next)).toEqual(
      new Map([
        ["wait", ["block"]],
        ["half", ["block"]],
      ]),
    );
    expect(countEdits(timed, next)).toBe(1);
    expect(countEdits(timed, setComment(next, "wait", "Wait longer"))).toBe(2);
    expect(countEdits(timed, setTime(next, "WAIT_TIME", 9000))).toBe(0);
  });

  it("finds a time in a comparison", () => {
    expect(rungsWithTime(timed, "HALF_WAY")).toEqual(["half"]);
    expect(editedElements(timed, setTime(timed, "HALF_WAY", 1))).toEqual(
      new Map([["half", ["logic"]]]),
    );
  });

  it("finds the line that declares it", () => {
    expect(timeLine("PROGRAM p\n  VAR CONSTANT\n    WAIT_TIME : TIME := T#1ms;", "WAIT_TIME")).toBe(
      3,
    );
    expect(timeLine("PROGRAM p", "WAIT_TIME")).toBe(0);
  });
});
