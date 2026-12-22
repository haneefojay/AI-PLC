import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// Proves the "no raw colours in components" rule (F0 DoD 2) is enforced by `pnpm lint`.
const eslint = new ESLint({ cwd: process.cwd() });

async function rawColourErrors(code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: "src/components/example.tsx" });
  return result.messages.filter((m) => m.ruleId === "no-restricted-syntax").length;
}

describe("raw colour lint rule", () => {
  // The first call loads the whole ESLint configuration, which can take longer than a test's 5 s
  // limit on a busy machine. Load it once here, so each test only times its own check.
  beforeAll(async () => {
    await rawColourErrors("");
  }, 60_000);

  it.each([
    ["hex in a style", `export const A = () => <div style={{ color: "#B3261E" }} />;`],
    ["short hex", `export const fill = "#fff";`],
    ["Tailwind arbitrary colour", `export const A = () => <p className="text-[#1f5fad]" />;`],
    ["colour function", "export const c = `rgb(12 34 56)`;"],
    ["oklch", `export const c = "oklch(0.6 0.2 20)";`],
  ])("rejects %s", async (_label, code) => {
    expect(await rawColourErrors(code)).toBeGreaterThan(0);
  });

  it.each([
    ["token classes", `export const A = () => <p className="bg-panel text-danger" />;`],
    ["fragment links", `export const A = () => <a href="#main-content">Skip</a>;`],
    ["tag names and addresses", `export const t = "T2_HIGH %IX0.6";`],
    ["CSS variables", `export const A = () => <div className="bg-(--color-panel)" />;`],
  ])("allows %s", async (_label, code) => {
    expect(await rawColourErrors(code)).toBe(0);
  });
});
