import { describe, expect, it } from "vitest";

import {
  EMPTY_PLAYGROUND,
  openDocument,
  parsePlaygroundState,
  newScratchId,
  scratchFileName,
} from "./playground-store";

describe("parsePlaygroundState", () => {
  it("reads a saved scratch file", () => {
    const raw = JSON.stringify({
      open: { kind: "scratch" },
      scratch: {
        id: "k1",
        fileName: "tank_fill.st",
        source: "PROGRAM p\nEND_PROGRAM\n",
        baseExampleId: "tank_fill",
      },
    });
    expect(parsePlaygroundState(raw)).toEqual({
      open: { kind: "scratch" },
      scratch: {
        id: "k1",
        fileName: "tank_fill.st",
        source: "PROGRAM p\nEND_PROGRAM\n",
        baseExampleId: "tank_fill",
      },
    });
  });

  it("gives a file saved without an id a stable one", () => {
    const raw = JSON.stringify({ open: null, scratch: { fileName: "a.st", source: "" } });
    expect(parsePlaygroundState(raw).scratch).toEqual({
      id: "saved",
      fileName: "a.st",
      source: "",
      baseExampleId: null,
    });
  });

  it.each([
    null,
    "",
    "not json",
    "42",
    JSON.stringify({ open: { kind: "scratch" } }),
    JSON.stringify({ scratch: { fileName: 3 } }),
  ])("falls back safely for %s", (raw) => {
    const state = parsePlaygroundState(raw);
    expect(state.open).toBeNull();
    expect(state.scratch).toBeNull();
  });
});

describe("openDocument", () => {
  it("opens an example read-only", () => {
    const doc = openDocument({
      open: { kind: "example", exampleId: "sbr_sequence" },
      scratch: null,
    });
    expect(doc).toMatchObject({
      kind: "example",
      fileName: "sbr_sequence.st",
      key: "example/sbr_sequence",
    });
  });

  it("opens the scratch file with its base example", () => {
    const doc = openDocument({
      open: { kind: "scratch" },
      scratch: { id: "k1", fileName: "tank_fill.st", source: "x", baseExampleId: "tank_fill" },
    });
    expect(doc?.kind).toBe("scratch");
    expect(doc?.key).toBe("scratch/k1");
    expect(doc?.kind === "scratch" && doc.base?.id).toBe("tank_fill");
  });

  it("is empty when nothing is open or the example is unknown", () => {
    expect(openDocument(EMPTY_PLAYGROUND)).toBeNull();
    expect(
      openDocument({ open: { kind: "example", exampleId: "gone" }, scratch: null }),
    ).toBeNull();
  });
});

describe("scratchFileName", () => {
  it.each([
    ["tank_fill.st", "tank_fill.st"],
    ["C:\\plc\\My Program.st", "My_Program.st"],
    ["notes.txt", "notes.txt.st"],
    ["", "untitled.st"],
    [null, "untitled.st"],
    ["../../etc/passwd", "passwd.st"],
  ])("%s → %s", (input, expected) => {
    expect(scratchFileName(input)).toBe(expected);
  });
});

describe("newScratchId", () => {
  it("differs between calls", () => {
    expect(newScratchId()).not.toBe(newScratchId());
  });
});
