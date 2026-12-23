import type { ExportFormat, ExportReason } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";
import { isApiError } from "./errors";
import { programsKey } from "./runs";

/** `export.v1` (docs/specs/export.md): what an export says about a program, and its files. */

/**
 * Read again at every opening and never kept: a run that has finished since changes what the
 * files say, and an old "Not verified" or "Passed" must not stand beside a download.
 */
export function programExportsQuery(programId: string) {
  return queryOptions({
    queryKey: [...programsKey, "exports", programId] as const,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/programs/{program_id}/exports", {
          params: { path: { program_id: programId } },
          signal,
        }),
      ),
    staleTime: 0,
    gcTime: 0,
  });
}

/** The file, byte for byte as the API sent it. */
export function downloadExport(programId: string, format: ExportFormat): Promise<Blob> {
  return unwrap(
    api.GET("/v1/programs/{program_id}/export", {
      params: { path: { program_id: programId }, query: { format } },
      parseAs: "blob",
    }),
  );
}

/** Why the API refused an export (`409`), or null when the error says something else. */
export function refusalReasons(error: unknown): ExportReason[] | null {
  if (!isApiError(error) || error.status !== 409 || !error.details?.length) return null;
  return error.details as unknown as ExportReason[];
}

/** Long enough for the browser to have read the file. */
const RELEASE_AFTER_MS = 30_000;

/** Hands a file to the browser's downloads under `filename`. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS);
}
