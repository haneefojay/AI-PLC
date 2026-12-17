import { describe, expect, it } from "vitest";

import type { EditorMarker } from "./diagnostics";
import {
  diagnosticDecorations,
  EOL_SEPARATOR,
  findIdentifierRanges,
  highlightDecorations,
} from "./decorations";

function marker(
  line: number,
  severity: EditorMarker["severity"],
  message: string,
  index: number,
): EditorMarker {
  return {
    startLineNumber: line,
    startColumn: 3,
    endLineNumber: line,
    endColumn: 5,
    severity,
    message,
    code: null,
    index,
  };
}

describe("diagnosticDecorations", () => {
  it("gives each line one icon and tint for its worst diagnostic, and every message in order", () => {
    const decorations = diagnosticDecorations(
      [
        marker(22, "warning", "Implicit narrowing conversion from INT to BOOL", 2),
        marker(21, "warning", "w first", 0),
        marker(21, "error", "Undeclared variable 'T2_HIHG'", 1),
      ],
      () => 40,
    );
    const line21 = decorations.filter((d) => d.range.startLineNumber === 21);
    expect(line21[0].options).toMatchObject({
      className: "st-line-error",
      glyphMarginClassName: "st-glyph-error",
    });
    expect(line21[1].options.after).toEqual({
      content: `w first${EOL_SEPARATOR}Undeclared variable 'T2_HIHG'`,
      inlineClassName: "st-eol-message st-eol-error",
    });
    const line22 = decorations.filter((d) => d.range.startLineNumber === 22);
    expect(line22[0].options.glyphMarginClassName).toBe("st-glyph-warning");
    expect(line22[1].options.after?.content).toBe("Implicit narrowing conversion from INT to BOOL");
    expect(line22[1].range).toMatchObject({ startColumn: 40, endColumn: 40 });
    expect(line22[1].options.showIfCollapsed).toBe(true);
  });

  it("is empty without markers", () => {
    expect(diagnosticDecorations([], () => 1)).toEqual([]);
  });
});

describe("highlightDecorations", () => {
  it("dedupes, sorts and drops lines outside the document", () => {
    expect(
      highlightDecorations([47, 36, 36, 99, 0], 60).map((d) => d.range.startLineNumber),
    ).toEqual([36, 47]);
  });
});

describe("findIdentifierRanges", () => {
  const source = "T2_HIGH AT %IX0.6 : BOOL;\nP1_FEED := NOT t2_high AND NOT T2_HIGH_ALARM;";

  it("finds whole-word occurrences, case-insensitively", () => {
    expect(findIdentifierRanges(source, "T2_HIGH")).toEqual([
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 8 },
      { startLineNumber: 2, startColumn: 16, endLineNumber: 2, endColumn: 23 },
    ]);
  });

  it("rejects anything that is not an identifier", () => {
    expect(findIdentifierRanges(source, "T2_HIGH.*")).toEqual([]);
    expect(findIdentifierRanges(source, "")).toEqual([]);
  });
});
