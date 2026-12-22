import { describe, expect, it, vi } from "vitest";

import { InternalsLog, readIndexAt, storedInternals } from "./internals-log";

const stored = storedInternals({
  version: 1,
  scenario: "normal",
  t_ms: [10, 60, 110, 400],
  values: [{ name: "T1.Q", type: "BOOL", values: [false, false, true, true] }],
});

describe("the read shown at a moment", () => {
  it.each([
    [0, 0],
    [35, 0], // as near to both: the earlier one, which had happened
    [36, 1],
    [100, 2],
    [210, 2],
    [211, null], // nothing within 100 ms: a gap is not a value
    [299, null],
    [300, 3],
    [500, 3],
    [501, null],
  ])("at %d ms is read %s", (at, index) => expect(readIndexAt(stored, at)).toBe(index));

  it("is none without reads", () => expect(readIndexAt({ ...stored, t: [] }, 0)).toBeNull());

  it("waits for live reads that are on their way, not for ever", () => {
    const live = { ...stored, live: true };
    expect(readIndexAt(live, 900)).toBe(3);
    expect(readIndexAt(live, 1500)).toBeNull();
    expect(readIndexAt(live, 250)).toBeNull();
  });
});

describe("InternalsLog", () => {
  it("appends chunks and tells its readers", () => {
    const log = new InternalsLog();
    const seen = vi.fn();
    log.subscribe(seen);
    const before = log.getSnapshot();
    log.append({ t_ms: [5, 105], values: { RUN: [true, false] } });
    log.append({ t_ms: [205, 305], values: { RUN: [true] } }); // did not change
    expect(seen).toHaveBeenCalledTimes(2);
    expect(log.getSnapshot()).not.toBe(before);
    expect(log.getSnapshot().t).toEqual([5, 105, 205, 305]);
    expect(log.getSnapshot().columns.get("RUN")).toEqual([true, false, true, true]);
    log.append({ t_ms: [405, 505], values: {} }); // nothing changed since the last chunk
    expect(log.getSnapshot().columns.get("RUN")).toEqual([true, false, true, true, true, true]);
  });

  it.each([
    ["repeats a time", { t_ms: [5], values: { RUN: [true] } }],
    ["has a column of another length", { t_ms: [105, 205, 305], values: { RUN: [true, false] } }],
    ["names a new value", { t_ms: [105], values: { OTHER: [true] } }],
  ])("stops at a chunk that %s", (_, chunk) => {
    const log = new InternalsLog();
    log.append({ t_ms: [5], values: { RUN: [true] } });
    log.append(chunk as Parameters<InternalsLog["append"]>[0]);
    log.append({ t_ms: [905], values: {} });
    expect(log.getSnapshot().t).toEqual([5]);
  });
});
