import type { editor } from "monaco-editor/editor/editor.api.js";

/**
 * Design tokens the editor theme is built from. Monaco needs literal colours, so they are read
 * from the CSS variables at runtime (`readThemeTokens`) instead of being repeated here: the
 * tokens in globals.css stay the only source of colour (MASTER.md; ai-plc-ui §7).
 */
export const THEME_TOKEN_NAMES = [
  "panel",
  "sunken",
  "canvas",
  "border",
  "border-strong",
  "fg",
  "fg-muted",
  "primary",
  "danger",
  "warning",
  "syn-type",
  "syn-literal",
  "diff-add",
  "diff-del",
] as const;

export type ThemeTokenName = (typeof THEME_TOKEN_NAMES)[number];

/** Token values as `#rrggbb` (or `#rrggbbaa`). */
export type ThemeTokens = Record<ThemeTokenName, string>;

export const ST_THEME_LIGHT = "zoralogic-st-light";
export const ST_THEME_DARK = "zoralogic-st-dark";

/** `#rrggbb` + alpha (0–1) → `#rrggbbaa`. */
export function withAlpha(hex: string, alpha: number): string {
  const base = hex.slice(0, 7);
  const byte = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return `${base}${byte.toString(16).padStart(2, "0")}`;
}

/** Strip the leading `#`: Monaco token rules take bare hex. */
function bare(hex: string): string {
  return hex.replace(/^#/, "").slice(0, 6);
}

/**
 * The Structured Text theme (design spec §5.3, §9.1): keywords `fg` bold; types and standard
 * FBs `syn-type`; literals `syn-literal`; comments `fg-muted` italic; operators `fg-muted`.
 * Red, amber, green, blue and magenta are never used for syntax, so a marker cannot be mistaken
 * for a keyword.
 */
export function buildStTheme(tokens: ThemeTokens, dark: boolean): editor.IStandaloneThemeData {
  const literal = bare(tokens["syn-literal"]);
  return {
    base: dark ? "vs-dark" : "vs",
    inherit: false,
    rules: [
      { token: "", foreground: bare(tokens.fg) },
      { token: "keyword", foreground: bare(tokens.fg), fontStyle: "bold" },
      { token: "type", foreground: bare(tokens["syn-type"]) },
      { token: "number", foreground: literal },
      { token: "time", foreground: literal },
      { token: "string", foreground: literal },
      { token: "boolean", foreground: literal },
      { token: "comment", foreground: bare(tokens["fg-muted"]), fontStyle: "italic" },
      { token: "operator", foreground: bare(tokens["fg-muted"]) },
      { token: "delimiter", foreground: bare(tokens["fg-muted"]) },
      { token: "address", foreground: bare(tokens.fg) },
      { token: "identifier", foreground: bare(tokens.fg) },
    ],
    colors: {
      "editor.background": tokens.panel,
      "editor.foreground": tokens.fg,
      "editorGutter.background": tokens.panel,
      "editorLineNumber.foreground": tokens["fg-muted"],
      "editorLineNumber.activeForeground": tokens.fg,
      "editorCursor.foreground": tokens.fg,
      "editor.lineHighlightBackground": withAlpha(tokens.sunken, 0.5),
      "editor.lineHighlightBorder": withAlpha(tokens.sunken, 0),
      "editor.selectionBackground": withAlpha(tokens.primary, 0.28),
      "editor.inactiveSelectionBackground": withAlpha(tokens.primary, 0.16),
      "editor.wordHighlightBackground": withAlpha(tokens.primary, 0.18),
      "editor.findMatchBackground": withAlpha(tokens.primary, 0.35),
      "editor.findMatchHighlightBackground": withAlpha(tokens.primary, 0.18),
      "editorBracketMatch.background": withAlpha(tokens.primary, 0.18),
      "editorBracketMatch.border": tokens["border-strong"],
      "editorIndentGuide.background1": tokens.border,
      "editorIndentGuide.activeBackground1": tokens["border-strong"],
      "editorWhitespace.foreground": tokens.border,
      "editorError.foreground": tokens.danger,
      "editorWarning.foreground": tokens.warning,
      "editorInfo.foreground": tokens["fg-muted"],
      "editorOverviewRuler.border": tokens.border,
      "editorOverviewRuler.background": tokens.panel,
      "editorOverviewRuler.errorForeground": tokens.danger,
      "editorOverviewRuler.warningForeground": tokens.warning,
      "editorOverviewRuler.infoForeground": tokens["fg-muted"],
      "editorMarkerNavigation.background": tokens.panel,
      "editorMarkerNavigationError.background": tokens.danger,
      "editorMarkerNavigationWarning.background": tokens.warning,
      "editorWidget.background": tokens.panel,
      "editorWidget.foreground": tokens.fg,
      "editorWidget.border": tokens["border-strong"],
      "editorSuggestWidget.background": tokens.panel,
      "editorSuggestWidget.border": tokens["border-strong"],
      "editorSuggestWidget.selectedBackground": tokens.sunken,
      "editorHoverWidget.background": tokens.panel,
      "editorHoverWidget.border": tokens["border-strong"],
      "input.background": tokens.panel,
      "input.border": tokens["border-strong"],
      focusBorder: tokens.primary,
      "scrollbarSlider.background": withAlpha(tokens["fg-muted"], 0.25),
      "scrollbarSlider.hoverBackground": withAlpha(tokens["fg-muted"], 0.4),
      "scrollbarSlider.activeBackground": withAlpha(tokens["fg-muted"], 0.55),
      "diffEditor.insertedLineBackground": tokens["diff-add"],
      "diffEditor.removedLineBackground": tokens["diff-del"],
      "diffEditor.insertedTextBackground": withAlpha(tokens["fg-muted"], 0.12),
      "diffEditor.removedTextBackground": withAlpha(tokens["fg-muted"], 0.12),
      "diffEditorGutter.insertedLineBackground": tokens["diff-add"],
      "diffEditorGutter.removedLineBackground": tokens["diff-del"],
      "diffEditor.diagonalFill": tokens.border,
      "diffEditor.unchangedRegionBackground": tokens.canvas,
      "diffEditor.unchangedRegionForeground": tokens["fg-muted"],
    },
  };
}

/** Convert a computed CSS colour (`rgb(r g b)`, `rgba(r, g, b, a)` or hex) to `#rrggbb[aa]`. */
export function cssColourToHex(value: string): string | null {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(trimmed)) return trimmed.toLowerCase();
  const numbers = trimmed.match(/-?[\d.]+%?/g);
  if (!numbers || numbers.length < 3) return null;
  const [r, g, b] = numbers.slice(0, 3).map((n) => Math.round(Number.parseFloat(n)));
  if ([r, g, b].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return null;
  const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  if (numbers.length >= 4) {
    const raw = numbers[3];
    const alpha = raw.endsWith("%") ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw);
    if (!Number.isNaN(alpha) && alpha < 1) return withAlpha(hex, alpha);
  }
  return hex;
}

/**
 * Read the current theme's tokens from the document. A probe element resolves each variable
 * (including aliases such as `--diff-add: var(--success-surface)`) to a computed colour.
 * Returns null when a token cannot be resolved (styles not loaded); the editor then keeps its
 * previous theme rather than inventing a colour.
 */
export function readThemeTokens(root: HTMLElement = document.documentElement): ThemeTokens | null {
  const probe = document.createElement("span");
  probe.style.display = "none";
  root.appendChild(probe);
  try {
    const tokens: Partial<ThemeTokens> = {};
    for (const name of THEME_TOKEN_NAMES) {
      probe.style.color = `var(--${name})`;
      const hex = cssColourToHex(getComputedStyle(probe).color);
      if (hex === null) return null;
      tokens[name] = hex;
    }
    return tokens as ThemeTokens;
  } finally {
    probe.remove();
  }
}
