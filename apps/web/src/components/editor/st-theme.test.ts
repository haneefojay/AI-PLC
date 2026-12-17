import { describe, expect, it } from "vitest";

import { buildStTheme, cssColourToHex, type ThemeTokens, withAlpha } from "./st-theme";

const LIGHT: ThemeTokens = {
  panel: "#f7f8f9",
  sunken: "#e1e4e8",
  canvas: "#eceef0",
  border: "#c5cbd3",
  "border-strong": "#737b85",
  fg: "#181b1f",
  "fg-muted": "#525860",
  primary: "#0b6e80",
  danger: "#c81e1e",
  warning: "#ca6a04",
  "syn-type": "#3f5d78",
  "syn-literal": "#7d5a1e",
  "diff-add": "#e6f4ea",
  "diff-del": "#fce8e8",
};

describe("cssColourToHex", () => {
  it.each([
    ["rgb(24, 27, 31)", "#181b1f"],
    ["rgb(24 27 31)", "#181b1f"],
    ["rgba(11, 110, 128, 0.5)", "#0b6e8080"],
    ["rgba(11, 110, 128, 1)", "#0b6e80"],
    ["#ABCDEF", "#abcdef"],
    ["var(--panel)", null],
    ["", null],
  ])("%s → %s", (input, expected) => {
    expect(cssColourToHex(input)).toBe(expected);
  });
});

describe("withAlpha", () => {
  it("appends an alpha byte", () => {
    expect(withAlpha("#0b6e80", 0.28)).toBe("#0b6e8047");
    expect(withAlpha("#0b6e80ff", 0)).toBe("#0b6e8000");
  });
});

describe("buildStTheme", () => {
  const theme = buildStTheme(LIGHT, false);
  const rule = (token: string) => theme.rules.find((r) => r.token === token);

  it("follows the quiet syntax palette (design spec §9.1)", () => {
    expect(rule("keyword")).toMatchObject({ foreground: "181b1f", fontStyle: "bold" });
    expect(rule("type")?.foreground).toBe("3f5d78");
    for (const literal of ["number", "time", "string", "boolean"]) {
      expect(rule(literal)?.foreground).toBe("7d5a1e");
    }
    expect(rule("comment")).toMatchObject({ foreground: "525860", fontStyle: "italic" });
    expect(rule("operator")?.foreground).toBe("525860");
  });

  it("never uses a meaning colour or the accent for syntax", () => {
    const allowed = new Set(
      ["fg", "fg-muted", "syn-type", "syn-literal"].map((n) =>
        LIGHT[n as keyof ThemeTokens].slice(1),
      ),
    );
    for (const r of theme.rules) {
      expect(allowed.has(r.foreground ?? "")).toBe(true);
    }
  });

  it("puts markers and diff tints on their tokens", () => {
    expect(theme.colors["editorError.foreground"]).toBe(LIGHT.danger);
    expect(theme.colors["editorWarning.foreground"]).toBe(LIGHT.warning);
    expect(theme.colors["diffEditor.insertedLineBackground"]).toBe(LIGHT["diff-add"]);
    expect(theme.colors["diffEditor.removedLineBackground"]).toBe(LIGHT["diff-del"]);
    expect(theme.colors["editor.background"]).toBe(LIGHT.panel);
  });

  it("picks the base by theme", () => {
    expect(buildStTheme(LIGHT, true).base).toBe("vs-dark");
    expect(theme.base).toBe("vs");
  });
});
