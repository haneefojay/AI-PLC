import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, type Page } from "@playwright/test";

/** Saves both files from the open Export dialog; the live tests compare them with the program. */
export async function saveBoth(page: Page, version: number) {
  const dialog = page.getByRole("dialog", { name: `Export v${version}` });
  const files: Record<string, { name: string; text: string }> = {};
  for (const name of ["Structured Text", "PLCopen XML"]) {
    const started = page.waitForEvent("download");
    await dialog.getByRole("button", { name: `Download ${name}` }).click();
    const download = await started;
    files[name] = {
      name: download.suggestedFilename(),
      text: await readFile(await download.path(), "utf8"),
    };
  }
  return { dialog, st: files["Structured Text"], xml: files["PLCopen XML"] };
}

/** The program under the header of an exported `.st` file (`export.v1` §3), and its hash. */
export function savedProgram(text: string) {
  const end = "\n*)\n\n";
  expect(text).toContain(end);
  const source = text.slice(text.indexOf(end) + end.length);
  return { source, sha256: createHash("sha256").update(source).digest("hex") };
}

/** A header's words without its line breaks. */
export const words = (text: string) => text.split(/\s+/).join(" ");
