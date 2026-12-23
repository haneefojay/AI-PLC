import type { DiagnosticSeverity } from "@aiplc/ts-contracts";

import type { EditorMarker, EditorRange } from "./diagnostics";

/** Structurally compatible with Monaco's IModelDeltaDecoration (kept plain for unit tests). */
export interface Decoration {
  range: EditorRange;
  options: {
    description: string;
    isWholeLine?: boolean;
    className?: string;
    inlineClassName?: string;
    glyphMarginClassName?: string;
    glyphMarginHoverMessage?: { value: string };
    linesDecorationsClassName?: string;
    after?: { content: string; inlineClassName: string };
    /** Render even on an empty range (Monaco drops collapsed injected text otherwise). */
    showIfCollapsed?: boolean;
    /** Monaco TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges. */
    stickiness?: 1;
  };
}

const RANK: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };

/** Separator between several compiler messages on one line. */
export const EOL_SEPARATOR = "   ·   ";

/**
 * Per affected line: one gutter icon and one line tint for the most severe diagnostic, and the
 * compiler's messages at the end of the line, unchanged, in the compiler's order.
 */
export function diagnosticDecorations(
  markers: readonly EditorMarker[],
  lineMaxColumn: (line: number) => number,
): Decoration[] {
  const byLine = new Map<number, EditorMarker[]>();
  for (const marker of markers) {
    const list = byLine.get(marker.startLineNumber) ?? [];
    list.push(marker);
    byLine.set(marker.startLineNumber, list);
  }
  const decorations: Decoration[] = [];
  for (const [line, list] of [...byLine.entries()].sort(([a], [b]) => a - b)) {
    const ordered = [...list].sort((a, b) => a.index - b.index);
    const worst = ordered.reduce((w, m) => (RANK[m.severity] < RANK[w.severity] ? m : w));
    const lineRange = { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 };
    decorations.push({
      range: lineRange,
      options: {
        description: "st-diagnostic-line",
        isWholeLine: true,
        className: `st-line-${worst.severity}`,
        glyphMarginClassName: `st-glyph-${worst.severity}`,
        glyphMarginHoverMessage: { value: ordered.map((m) => m.message).join("\n\n") },
        stickiness: 1,
      },
    });
    decorations.push({
      range: {
        startLineNumber: line,
        startColumn: lineMaxColumn(line),
        endLineNumber: line,
        endColumn: lineMaxColumn(line),
      },
      options: {
        description: "st-diagnostic-message",
        showIfCollapsed: true,
        after: {
          content: ordered.map((m) => m.message).join(EOL_SEPARATOR),
          inlineClassName: `st-eol-message st-eol-${worst.severity}`,
        },
        stickiness: 1,
      },
    });
  }
  return decorations;
}

export function addressDecorations(ranges: readonly EditorRange[]): Decoration[] {
  return ranges.map((range) => ({
    range,
    options: { description: "st-address", inlineClassName: "st-address", stickiness: 1 },
  }));
}

/** Lines linked to a selected failure (F4): a 3 px danger bar and a light tint. */
export function highlightDecorations(lines: readonly number[], lineCount: number): Decoration[] {
  return [...new Set(lines)]
    .filter((line) => line >= 1 && line <= lineCount)
    .sort((a, b) => a - b)
    .map((line) => ({
      range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
      options: {
        description: "st-related-line",
        isWholeLine: true,
        className: "st-line-related",
        linesDecorationsClassName: "st-line-related-bar",
      },
    }));
}

/** The selected rung's lines (design spec §15.4): neutral, because red means a problem. */
export function rungDecorations(
  lines: readonly [number, number] | null,
  lineCount: number,
): Decoration[] {
  if (!lines || lines[0] > lineCount) return [];
  return [
    {
      range: {
        startLineNumber: lines[0],
        startColumn: 1,
        endLineNumber: Math.min(lines[1], lineCount),
        endColumn: 1,
      },
      options: {
        description: "st-rung",
        isWholeLine: true,
        className: "st-line-rung",
        linesDecorationsClassName: "st-line-rung-bar",
      },
    },
  ];
}

export function selectionDecorations(ranges: readonly EditorRange[]): Decoration[] {
  return ranges.map((range) => ({
    range,
    options: {
      description: "st-identifier",
      inlineClassName: "st-identifier-selected",
      stickiness: 1,
    },
  }));
}

/**
 * Whole-word, case-insensitive occurrences of an identifier (ST identifiers are case-insensitive).
 * Mentions in comments count too: a tag named in a comment still refers to that tag.
 */
export function findIdentifierRanges(source: string, identifier: string): EditorRange[] {
  if (!/^[A-Za-z_]\w*$/.test(identifier)) return [];
  const pattern = new RegExp(`(?<![\\w%])${identifier}(?!\\w)`, "gi");
  const ranges: EditorRange[] = [];
  source.split("\n").forEach((text, index) => {
    for (const match of text.matchAll(pattern)) {
      const start = (match.index ?? 0) + 1;
      ranges.push({
        startLineNumber: index + 1,
        startColumn: start,
        endLineNumber: index + 1,
        endColumn: start + identifier.length,
      });
    }
  });
  return ranges;
}
