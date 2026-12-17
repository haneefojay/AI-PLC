import type { Diagnostic, DiagnosticSeverity } from "@aiplc/ts-contracts";

/** A range in Monaco's terms: 1-based lines and columns, end column exclusive. */
export interface EditorRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface EditorMarker extends EditorRange {
  severity: DiagnosticSeverity;
  /** The compiler's message, unchanged (toolchain.v1 invariant). */
  message: string;
  code: string | null;
  /** Index in the compiler's list, so the problems list and the editor refer to one item. */
  index: number;
}

/** What the editor needs to know about the document to place a marker. */
export interface DocumentShape {
  getLineCount(): number;
  getLineMaxColumn(line: number): number;
  /** The word under a position, if any (Monaco `getWordAtPosition`). */
  getWordAtPosition?(position: { lineNumber: number; column: number }): {
    startColumn: number;
    endColumn: number;
  } | null;
}

const SEVERITY_RANK: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };

/** Errors first, then warnings, then info, otherwise in the compiler's order (stable). */
export function orderDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics
    .map((diagnostic, index) => ({ diagnostic, index }))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.diagnostic.severity] - SEVERITY_RANK[b.diagnostic.severity] ||
        a.index - b.index,
    )
    .map(({ diagnostic }) => diagnostic);
}

/** A diagnostic the compiler gave no line for is shown at the end of the file, never guessed. */
export function isUnlocated(diagnostic: Diagnostic): boolean {
  return diagnostic.line === null || diagnostic.line === undefined;
}

/**
 * Map located diagnostics to editor markers. The span is the compiler's when it gives one; with
 * only a start, the word at that position (or one character); with only a line, the whole line.
 * Diagnostics without a line, or pointing past the end of the document, produce no marker: the
 * caller shows them as "End of file" rows.
 */
export function toMarkers(diagnostics: readonly Diagnostic[], doc: DocumentShape): EditorMarker[] {
  const lineCount = doc.getLineCount();
  const markers: EditorMarker[] = [];
  diagnostics.forEach((diagnostic, index) => {
    const line = diagnostic.line;
    if (line === null || line === undefined || line < 1 || line > lineCount) return;
    const maxColumn = doc.getLineMaxColumn(line);
    const common = {
      severity: diagnostic.severity,
      message: diagnostic.message,
      code: diagnostic.code ?? null,
      index,
    };
    const column = diagnostic.column ?? null;
    if (column === null) {
      markers.push({
        ...common,
        startLineNumber: line,
        startColumn: 1,
        endLineNumber: line,
        endColumn: maxColumn,
      });
      return;
    }
    const startColumn = Math.min(column, maxColumn);
    const endLine = diagnostic.end_line ?? null;
    const endColumn = diagnostic.end_column ?? null;
    if (endLine !== null && endColumn !== null && endLine >= line && endLine <= lineCount) {
      const clampedEnd = Math.min(endColumn, doc.getLineMaxColumn(endLine));
      if (endLine > line || clampedEnd > startColumn) {
        markers.push({
          ...common,
          startLineNumber: line,
          startColumn,
          endLineNumber: endLine,
          endColumn: clampedEnd,
        });
        return;
      }
    }
    const word = doc.getWordAtPosition?.({ lineNumber: line, column: startColumn }) ?? null;
    const wordEnd = word && word.startColumn <= startColumn ? word.endColumn : null;
    markers.push({
      ...common,
      startLineNumber: line,
      startColumn,
      endLineNumber: line,
      endColumn:
        wordEnd !== null && wordEnd > startColumn ? wordEnd : Math.min(startColumn + 1, maxColumn),
    });
  });
  return markers;
}

/** "Ln 21, Col 30", "Ln 21" or "End of file" (design spec §5.4). */
export function locationLabel(diagnostic: Diagnostic): string {
  if (isUnlocated(diagnostic)) return "End of file";
  const column = diagnostic.column ?? null;
  return column === null ? `Ln ${diagnostic.line}` : `Ln ${diagnostic.line}, Col ${column}`;
}

export interface DiagnosticCounts {
  errors: number;
  warnings: number;
  infos: number;
}

export function countDiagnostics(diagnostics: readonly Diagnostic[]): DiagnosticCounts {
  const counts: DiagnosticCounts = { errors: 0, warnings: 0, infos: 0 };
  for (const d of diagnostics) {
    if (d.severity === "error") counts.errors += 1;
    else if (d.severity === "warning") counts.warnings += 1;
    else counts.infos += 1;
  }
  return counts;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "2 errors · 1 warning", "1 warning", "0 problems". */
export function summariseCounts({ errors, warnings, infos }: DiagnosticCounts): string {
  const parts = [
    errors > 0 ? plural(errors, "error") : null,
    warnings > 0 ? plural(warnings, "warning") : null,
    infos > 0 ? plural(infos, "note") : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : "0 problems";
}

/** Screen-reader announcement for a finished compile (design spec §8). */
export function announceResult({ errors, warnings, infos }: DiagnosticCounts): string {
  const problems = [
    errors > 0 ? plural(errors, "error") : null,
    warnings > 0 ? plural(warnings, "warning") : null,
    infos > 0 ? plural(infos, "note") : null,
  ].filter((part): part is string => part !== null);
  if (problems.length === 0) return "Compiled with no problems";
  const joined =
    problems.length === 1
      ? problems[0]
      : `${problems.slice(0, -1).join(", ")} and ${problems.at(-1)}`;
  return errors > 0 ? `Compile failed with ${joined}` : `Compiled with ${joined}`;
}

/**
 * Ranges of direct addresses (`%IX0.0`) outside comments and strings, for the engraved-plate
 * decoration (design spec §5.3, §9.4). A small scanner, so `(* %QX0.0 *)` is left alone.
 */
export function findAddressRanges(source: string): EditorRange[] {
  const ranges: EditorRange[] = [];
  let line = 1;
  let column = 1;
  let i = 0;
  const advance = (count: number) => {
    for (let k = 0; k < count && i < source.length; k += 1) {
      if (source[i] === "\n") {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
    }
  };
  const skipUntil = (terminator: string) => {
    while (i < source.length && !source.startsWith(terminator, i)) advance(1);
    advance(terminator.length);
  };
  const address = /%[IQM][XBWDL]?\d+(?:\.\d+)*/y;
  while (i < source.length) {
    if (source.startsWith("(*", i)) {
      advance(2);
      skipUntil("*)");
    } else if (source.startsWith("/*", i)) {
      advance(2);
      skipUntil("*/");
    } else if (source.startsWith("//", i)) {
      skipUntil("\n");
    } else if (source[i] === "'" || source[i] === '"') {
      const quote = source[i];
      advance(1);
      while (i < source.length && source[i] !== quote && source[i] !== "\n") {
        advance(source[i] === "$" ? 2 : 1);
      }
      advance(1);
    } else if (source[i] === "%") {
      address.lastIndex = i;
      const match = address.exec(source);
      if (match) {
        ranges.push({
          startLineNumber: line,
          startColumn: column,
          endLineNumber: line,
          endColumn: column + match[0].length,
        });
        advance(match[0].length);
      } else {
        advance(1);
      }
    } else {
      advance(1);
    }
  }
  return ranges;
}
