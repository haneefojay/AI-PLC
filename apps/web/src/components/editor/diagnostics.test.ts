import type { Diagnostic } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import mixed from "../../../e2e/fixtures/compile/mixed.json";
import parseError from "../../../e2e/fixtures/compile/parse-error.json";
import eof from "../../../e2e/fixtures/compile/eof.json";
import {
  announceResult,
  countDiagnostics,
  findAddressRanges,
  locationLabel,
  orderDiagnostics,
  summariseCounts,
  toMarkers,
  type DocumentShape,
} from "./diagnostics";

/** A document backed by plain text, with Monaco-like word lookup. */
function doc(source: string): DocumentShape {
  const lines = source.split("\n");
  return {
    getLineCount: () => lines.length,
    getLineMaxColumn: (line) => lines[line - 1].length + 1,
    getWordAtPosition: ({ lineNumber, column }) => {
      const text = lines[lineNumber - 1];
      for (const match of text.matchAll(/[A-Za-z_]\w*/g)) {
        const start = (match.index ?? 0) + 1;
        const end = start + match[0].length;
        if (column >= start && column <= end) return { startColumn: start, endColumn: end };
      }
      return null;
    },
  };
}

function d(partial: Partial<Diagnostic>): Diagnostic {
  return {
    line: null,
    column: null,
    end_line: null,
    end_column: null,
    severity: "error",
    code: null,
    message: "m",
    ...partial,
  };
}

describe("toMarkers (real compiler results)", () => {
  it("uses the compiler's span, end column exclusive", () => {
    const [marker] = toMarkers(mixed.response.diagnostics as Diagnostic[], doc(mixed.source));
    expect(marker).toMatchObject({
      startLineNumber: 17,
      startColumn: 30,
      endLineNumber: 17,
      endColumn: 37,
      severity: "error",
      message: "Undeclared variable 'T2_HIHG'",
    });
    const line = mixed.source.split("\n")[16];
    expect(line.slice(marker.startColumn - 1, marker.endColumn - 1)).toBe("T2_HIHG");
  });

  it("spans the word at the position when the compiler gives only a start", () => {
    const [marker] = toMarkers(
      parseError.response.diagnostics as Diagnostic[],
      doc(parseError.source),
    );
    const line = parseError.source.split("\n")[marker.startLineNumber - 1];
    expect(line.slice(marker.startColumn - 1, marker.endColumn - 1)).toBe("P1_FEED");
    expect(marker.message).toBe("Expected `Semicolon`, found identifier `P1_FEED`.");
  });

  it("gives no marker for an end-of-file diagnostic", () => {
    expect(toMarkers(eof.response.diagnostics as Diagnostic[], doc(eof.source))).toEqual([]);
  });

  it("keeps the message unchanged", () => {
    const markers = toMarkers(mixed.response.diagnostics as Diagnostic[], doc(mixed.source));
    expect(markers.map((m) => m.message)).toEqual(mixed.response.diagnostics.map((x) => x.message));
  });
});

describe("toMarkers (edge cases)", () => {
  const source = "a := 1;\nb := 2;";

  it("marks the whole line when only the line is known", () => {
    expect(toMarkers([d({ line: 2 })], doc(source))[0]).toMatchObject({
      startColumn: 1,
      endColumn: 8,
    });
  });

  it("skips lines past the end of the document (stale result)", () => {
    expect(toMarkers([d({ line: 9, column: 1 })], doc(source))).toEqual([]);
  });

  it("falls back to one character when there is no word", () => {
    expect(toMarkers([d({ line: 1, column: 3 })], doc(source))[0]).toMatchObject({
      startColumn: 3,
      endColumn: 4,
    });
  });

  it("keeps a multi-line span", () => {
    expect(
      toMarkers([d({ line: 1, column: 1, end_line: 2, end_column: 3 })], doc(source))[0],
    ).toMatchObject({
      endLineNumber: 2,
      endColumn: 3,
    });
  });

  it("records the compiler's index", () => {
    expect(toMarkers([d({}), d({ line: 2, column: 1 })], doc(source))[0].index).toBe(1);
  });
});

describe("ordering, labels and summaries", () => {
  it("puts errors before warnings and keeps the compiler's order", () => {
    const list = [
      d({ severity: "warning", message: "w1" }),
      d({ message: "e1" }),
      d({ severity: "info", message: "i" }),
      d({ message: "e2" }),
    ];
    expect(orderDiagnostics(list).map((x) => x.message)).toEqual(["e1", "e2", "w1", "i"]);
  });

  it.each([
    [d({ line: 21, column: 30 }), "Ln 21, Col 30"],
    [d({ line: 4 }), "Ln 4"],
    [d({}), "End of file"],
  ])("labels the location", (diagnostic, label) => {
    expect(locationLabel(diagnostic)).toBe(label);
  });

  it("summarises and announces", () => {
    const counts = countDiagnostics(mixed.response.diagnostics as Diagnostic[]);
    expect(counts).toEqual({ errors: 1, warnings: 1, infos: 0 });
    expect(summariseCounts(counts)).toBe("1 error · 1 warning");
    expect(summariseCounts({ errors: 2, warnings: 0, infos: 0 })).toBe("2 errors");
    expect(summariseCounts({ errors: 0, warnings: 0, infos: 0 })).toBe("0 problems");
    expect(announceResult(counts)).toBe("Compile failed with 1 error and 1 warning");
    expect(announceResult({ errors: 0, warnings: 2, infos: 0 })).toBe("Compiled with 2 warnings");
    expect(announceResult({ errors: 0, warnings: 0, infos: 0 })).toBe("Compiled with no problems");
  });
});

describe("findAddressRanges", () => {
  it("finds addresses in declarations", () => {
    const ranges = findAddressRanges("  START_PB AT %IX0.0 : BOOL;\n  LEVEL AT %IW1 : INT;");
    expect(ranges).toEqual([
      { startLineNumber: 1, startColumn: 15, endLineNumber: 1, endColumn: 21 },
      { startLineNumber: 2, startColumn: 12, endLineNumber: 2, endColumn: 16 },
    ]);
  });

  it("ignores addresses in comments and strings", () => {
    const source =
      "(* was %QX0.1\n   now %QX0.2 *) // %IX9.9\nmsg := 'see %IW0';\nP1 AT %QX0.0 : BOOL;";
    expect(findAddressRanges(source)).toEqual([
      { startLineNumber: 4, startColumn: 7, endLineNumber: 4, endColumn: 13 },
    ]);
  });

  it("finds every address in the reference programs", async () => {
    const { ST_EXAMPLES } = await import("./examples");
    for (const example of ST_EXAMPLES) {
      const expected = example.source.split("\n").filter((l) => /\bAT\s+%/.test(l)).length;
      expect(findAddressRanges(example.source)).toHaveLength(expected);
    }
  });
});
