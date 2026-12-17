import { formatKiB } from "@/components/editor/format";

import { scratchFileName } from "./playground-store";

/**
 * Largest file the playground opens. Above 64 KiB it still opens (the user can trim it, and the
 * compile shows the 413 state), but megabytes of text would only slow the editor down.
 */
export const MAX_OPEN_BYTES = 1024 * 1024;

export type OpenedFile =
  { ok: true; fileName: string; source: string } | { ok: false; message: string };

/** Read a dropped or chosen file as a Structured Text program. */
export async function readProgramFile(file: File): Promise<OpenedFile> {
  if (file.size > MAX_OPEN_BYTES) {
    return {
      ok: false,
      message: `${file.name} is ${formatKiB(file.size)}. The playground opens files up to 1 MiB; the compiler accepts up to 64 KiB.`,
    };
  }
  let source: string;
  try {
    source = await file.text();
  } catch {
    return { ok: false, message: `${file.name} could not be read.` };
  }
  if (source.includes("\u0000")) {
    return { ok: false, message: `${file.name} is not a text file.` };
  }
  return { ok: true, fileName: scratchFileName(file.name), source };
}
