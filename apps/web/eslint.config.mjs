import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Colours come only from design tokens (design-system/MASTER.md; ai-plc-ui skill §7).
// Raw hex, colour functions and Tailwind arbitrary colours in source code are errors.
const RAW_HEX = String.raw`(^|[\s:(\[,'"=])#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![\w-])`;
const COLOUR_FUNCTION = String.raw`\b(rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(`;
const RAW_COLOUR_MESSAGE =
  "Use a design token (for example bg-panel, text-danger) instead of a raw colour value.";
const rawColourRules = [RAW_HEX, COLOUR_FUNCTION].flatMap((pattern) => [
  { selector: `Literal[value=/${pattern}/]`, message: RAW_COLOUR_MESSAGE },
  { selector: `TemplateElement[value.raw=/${pattern}/]`, message: RAW_COLOUR_MESSAGE },
  { selector: `JSXText[value=/${pattern}/]`, message: RAW_COLOUR_MESSAGE },
]);

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // A leading underscore marks a deliberately unused binding.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", ...rawColourRules],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
