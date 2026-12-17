import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// F0 DoD: "Contrast AA in both themes for every token pair". Reads the real tokens from
// globals.css, so changing a colour without keeping AA fails CI.
const css = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block in globals.css`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]),
  );
}

const themes = { light: block(":root,\n.light"), dark: block(".dark") };

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5; // WCAG 1.4.3, normal text
const UI = 3; // WCAG 1.4.11, UI components and graphical objects

const SURFACES = ["canvas", "panel", "sunken"];
const SEMANTICS = ["danger", "warning", "success", "action", "energised"];

type Pair = [fg: string, bg: string, min: number];

const pairs: Pair[] = [
  ...SURFACES.flatMap((s): Pair[] => [
    ["fg", s, TEXT],
    ["fg-muted", s, TEXT],
    ["border-strong", s, UI], // input and control outlines
    ["primary", s, UI], // focus ring and primary button edge
  ]),
  ["primary-fg", "primary", TEXT],
  ["primary-fg", "primary-hover", TEXT],
  ["primary-fg", "primary-pressed", TEXT],
  ...SEMANTICS.flatMap((k): Pair[] => [
    ...SURFACES.map((s): Pair => [`${k}-text`, s, TEXT]),
    [`${k}-text`, `${k}-surface`, TEXT],
    [`${k}-fg`, k, TEXT],
    [k, "panel", UI],
    [k, "canvas", UI],
    [`${k}-border`, "panel", UI],
    [`${k}-border`, `${k}-surface`, UI],
    ["fg", `${k}-surface`, TEXT],
  ]),
  // Code: syntax colours on every surface and on both diff line tints (docs/design/spec.md §9)
  ...["syn-type", "syn-literal"].flatMap((t): Pair[] => [
    ...SURFACES.map((s): Pair => [t, s, TEXT]),
    [t, "success-surface", TEXT],
    [t, "danger-surface", TEXT],
  ]),
];

describe.each(Object.entries(themes))("%s theme", (_name, tokens) => {
  it("defines every token the pairs use", () => {
    const missing = [...new Set(pairs.flatMap(([a, b]) => [a, b]))].filter((t) => !tokens[t]);
    expect(missing).toEqual([]);
  });

  it.each(pairs)("%s on %s meets %s:1", (fg, bg, min) => {
    expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(min);
  });

  it("keeps the brand accent distinct in hue from every reserved colour", () => {
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const accent = hue(tokens.primary);
    for (const k of SEMANTICS) {
      const delta = Math.abs(accent - hue(tokens[k]));
      expect(Math.min(delta, 360 - delta), `${k} vs primary`).toBeGreaterThanOrEqual(25);
    }
  });
});

describe("contrast", () => {
  it("matches WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});
