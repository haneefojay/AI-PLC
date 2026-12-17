// Grammar tokenisation runs Monaco's own Monarch engine (jsdom), so the tests see exactly the
// tokens the editor will colour. Loading Monaco takes a few seconds, hence the long hook timeout.
import { beforeAll, describe, expect, it } from "vitest";

import { ST_EXAMPLES } from "./examples";
import { registerStLanguage, type MonacoApi } from "./register-st";
import { ST_LANGUAGE_ID, stLanguageConfiguration } from "./st-language";

let monaco: MonacoApi;

beforeAll(async () => {
  monaco = await import("monaco-editor/editor/editor.api.js");
  registerStLanguage(monaco);
}, 60_000);

/** Tokenise and return [text, token type] pairs, dropping whitespace. */
function tokens(source: string): [string, string][] {
  const lines = source.split("\n");
  const result: [string, string][] = [];
  monaco.editor.tokenize(source, ST_LANGUAGE_ID).forEach((lineTokens, index) => {
    const line = lines[index];
    lineTokens.forEach((token, i) => {
      const end = i + 1 < lineTokens.length ? lineTokens[i + 1].offset : line.length;
      const text = line.slice(token.offset, end);
      const type = token.type.replace(`.${ST_LANGUAGE_ID}`, "");
      if (text.trim() !== "") result.push([text.trim(), type]);
    });
  });
  return result;
}

function typeOf(source: string, text: string): string | undefined {
  return tokens(source).find(([t]) => t === text)?.[1];
}

describe("Structured Text grammar", () => {
  it.each([
    ["PROGRAM", "keyword"],
    ["end_program", "keyword"],
    ["VAR_INPUT", "keyword"],
    ["AND", "keyword"],
    ["NOT", "keyword"],
  ])("%s is a keyword (case-insensitive)", (word, type) => {
    expect(typeOf(`${word}`, word)).toBe(type);
  });

  it.each(["BOOL", "INT", "TIME", "TON", "CTU", "R_TRIG", "lreal"])("%s is a type", (word) => {
    expect(typeOf(`x : ${word};`, word)).toBe("type");
  });

  it.each(["T#5s", "TIME#1h_30m", "t#250ms", "T#1d2h3m4s5ms", "LT#-2.5us", "T#90s"])(
    "%s is a time literal",
    (literal) => {
      expect(tokens(`PT := ${literal};`)).toContainEqual([literal, "time"]);
    },
  );

  it.each(["%IX0.0", "%QX0.1", "%IW0", "%MD10", "%QW1", "%IX1.2.3"])(
    "%s is an address",
    (address) => {
      expect(tokens(`START_PB AT ${address} : BOOL;`)).toContainEqual([address, "address"]);
    },
  );

  it.each(["42", "1_000", "3.14", "1.0E3", "16#FF", "2#1010_0001", "INT#5"])(
    "%s is a number",
    (literal) => {
      expect(tokens(`x := ${literal};`)).toContainEqual([literal, "number"]);
    },
  );

  it("marks TRUE and FALSE as booleans", () => {
    expect(typeOf("a := TRUE;", "TRUE")).toBe("boolean");
    expect(typeOf("a := false;", "false")).toBe("boolean");
  });

  it("marks strings with $-escapes", () => {
    expect(tokens("msg := 'Tank $'T2$' high';")).toContainEqual(["'Tank $'T2$' high'", "string"]);
  });

  it("handles block comments across lines and line comments", () => {
    const source = "(* fill T2\n   until T2_HIGH *)\nP1_FEED := TRUE; // pump on";
    const types = tokens(source);
    expect(types).toContainEqual(["(* fill T2", "comment"]);
    expect(types).toContainEqual(["until T2_HIGH *)", "comment"]);
    expect(types).toContainEqual(["// pump on", "comment"]);
    expect(types).toContainEqual(["P1_FEED", "identifier"]);
  });

  it("does not treat a keyword inside a comment as a keyword", () => {
    expect(tokens("(* IF this THEN that *)")).toEqual([["(* IF this THEN that *)", "comment"]]);
  });

  it("separates assignment and comparison operators from identifiers", () => {
    expect(tokens("step := step + 1;")).toEqual([
      ["step", "identifier"],
      [":=", "operator"],
      ["step", "identifier"],
      ["+", "operator"],
      ["1", "number"],
      [";", "delimiter"],
    ]);
    expect(typeOf("a <> b", "<>")).toBe("operator");
    expect(typeOf("t(IN := a)", "IN")).toBe("identifier");
  });

  it("leaves identifiers that start like keywords alone", () => {
    expect(typeOf("IF_DONE := ENDING;", "IF_DONE")).toBe("identifier");
    expect(typeOf("x := TONNAGE;", "TONNAGE")).toBe("identifier");
  });

  describe.each(ST_EXAMPLES.map((example) => [example.fileName, example] as const))(
    "reference program %s",
    (_name, example) => {
      it("tokenises every addressed declaration as tag, keyword, address, type", () => {
        const declarations = example.source
          .split("\n")
          .filter((line) => /\bAT\s+%/.test(line))
          .map((line) => line.replace(/\(\*.*\*\)/, "").trim());
        expect(declarations.length).toBeGreaterThan(0);
        for (const declaration of declarations) {
          const types = tokens(declaration).map(([, type]) => type);
          expect(types.slice(0, 4)).toEqual(["identifier", "keyword", "address", "delimiter"]);
          expect(types[4]).toBe("type");
        }
      });

      it("has no untyped tokens outside whitespace", () => {
        const untyped = tokens(example.source).filter(([, type]) => type === "");
        expect(untyped).toEqual([]);
      });

      it("finds every time literal and comment", () => {
        const all = tokens(example.source);
        for (const literal of example.source.match(/\bT#\w+/g) ?? []) {
          expect(all).toContainEqual([literal, "time"]);
        }
        for (const comment of example.source.match(/\(\*[^*]*\*\)/g) ?? []) {
          expect(
            all.some(([text, type]) => type === "comment" && text.startsWith(comment.slice(0, 8))),
          ).toBe(true);
        }
      });
    },
  );
});

describe("Structured Text language configuration", () => {
  it("auto-closes only single characters, which Monaco can type over", () => {
    // A multi-character pair such as "(*" / "*)" leaves a stray close when the user types it.
    for (const pair of stLanguageConfiguration.autoClosingPairs ?? []) {
      expect(pair.open).toHaveLength(1);
      expect(pair.close).toHaveLength(1);
    }
  });
});
