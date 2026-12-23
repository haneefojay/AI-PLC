import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import type { Page } from "@playwright/test";

/** One printed page: its size in millimetres and its words in reading order. */
export interface PrintedPage {
  width: number;
  height: number;
  text: string;
}

const mm = (points: number) => Math.round((points / 72) * 25.4);

/**
 * What the browser prints, page by page. Pixels differ between machines; sizes, breaks and words do
 * not, so the printouts are tested by these. Pictures of them are in docs/design/screenshots/.
 */
export async function print(page: Page): Promise<PrintedPage[]> {
  const data = new Uint8Array(await page.pdf({ preferCSSPageSize: true }));
  const task = getDocument({ data, verbosity: 0 });
  const pdf = await task.promise;
  const pages: PrintedPage[] = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const sheet = await pdf.getPage(n);
    const { width, height } = sheet.getViewport({ scale: 1 });
    const { items } = await sheet.getTextContent();
    const text = items
      .map((item) => ("str" in item ? item.str + (item.hasEOL ? " " : "") : ""))
      .join("")
      .replace(/\s+/g, " ");
    pages.push({ width: mm(width), height: mm(height), text });
  }
  await task.destroy();
  return pages;
}
