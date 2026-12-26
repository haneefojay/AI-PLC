import type {
  AgentRound,
  IoSpec,
  PlantDetail,
  Run,
  SpecState,
  SpecStreamEvent,
  SpecVersion,
} from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";
import { ApiError } from "./errors";
import { runsKey } from "./runs";

/** `io-spec.v1` (docs/specs/io-spec.md) and `agent.v1` (docs/specs/agent-tools.md). */

export const specKey = (projectId: string) => ["spec", projectId] as const;

export function specQuery(projectId: string) {
  return queryOptions({
    queryKey: specKey(projectId),
    queryFn: ({ signal }): Promise<SpecState> =>
      unwrap(
        api.GET("/v1/projects/{project_id}/spec", {
          params: { path: { project_id: projectId } },
          signal,
        }),
      ),
  });
}

/** `plant_id` left out keeps the chosen plant; null means no plant (level 1). */
export function patchSpec(
  projectId: string,
  body: { revision: number; draft: IoSpec; plant_id?: string | null },
): Promise<SpecState> {
  return unwrap(
    api.PATCH("/v1/projects/{project_id}/spec", {
      params: { path: { project_id: projectId } },
      body,
    }),
  );
}

export function confirmSpec(projectId: string, revision: number): Promise<SpecVersion> {
  return unwrap(
    api.POST("/v1/projects/{project_id}/spec/confirm", {
      params: { path: { project_id: projectId } },
      body: { revision },
    }),
  );
}

/** A confirmed specification’s scripted bench or its pinned level 2 plant. */
export function benchQuery(projectId: string, versionId: string, plantId?: string) {
  return queryOptions({
    queryKey: ["spec", projectId, "bench", versionId, plantId] as const,
    // As for a plant: openapi-fetch widens the interlock pair to an array.
    queryFn: async ({ signal }): Promise<PlantDetail> =>
      (await unwrap(
        api.GET("/v1/projects/{project_id}/spec/versions/{version_id}/bench", {
          params: {
            query: { plant_id: plantId },
            path: { project_id: projectId, version_id: versionId },
          },
          signal,
        }),
      )) as PlantDetail,
    staleTime: Infinity,
  });
}

/** The reply stream ended without its `done` or `error` event. */
export class InterruptedReplyError extends Error {
  override readonly name = "InterruptedReplyError";
}

/** The JSON events of a `text/event-stream` body, however the bytes are split. */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SpecStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? ""; // not finished yet; dropped if the stream ends here
      for (const block of blocks) {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) yield JSON.parse(data) as SpecStreamEvent;
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/**
 * Send one message and read the reply. Resolves with the new revision, or with the safe code the
 * stream ended on. Throws an `ApiError` when the API refused the message, and
 * `InterruptedReplyError` when the connection dropped before the end.
 */
export async function sendSpecMessage(
  projectId: string,
  body: { revision: number; message: string; plant_id?: string | null },
  onText: (text: string) => void,
): Promise<{ revision: number } | { code: string }> {
  let result;
  try {
    result = await api.POST("/v1/projects/{project_id}/spec/messages", {
      params: { path: { project_id: projectId } },
      body,
      parseAs: "stream",
    });
  } catch {
    // The message may or may not have arrived: the caller reads the conversation to find out.
    throw new InterruptedReplyError("No answer from the API.");
  }
  if (!result.response.ok) throw ApiError.fromResponse(result.response, result.error);
  const stream = result.data as ReadableStream<Uint8Array> | null | undefined;
  if (!stream) throw new InterruptedReplyError("The reply had no body.");
  let text = "";
  try {
    for await (const event of readEvents(stream)) {
      if (event.type === "delta") onText((text += event.text ?? ""));
      else if (event.type === "error") return { code: event.code ?? "internal_error" };
      else return { revision: event.revision ?? body.revision + 1 };
    }
  } catch {
    throw new InterruptedReplyError("The connection dropped.");
  }
  throw new InterruptedReplyError("The reply ended early.");
}

// --- agent runs -------------------------------------------------------------------------------

/** Start an agent run on a confirmed version; `idempotencyKey` as for `createRun`. */
export function createAgentRun(
  body: { spec_version_id: string; plant_id: string | null },
  idempotencyKey: string,
): Promise<Run> {
  return unwrap(
    api.POST("/v1/runs", {
      body: { mode: "agent", seed: 0, ...body },
      params: { header: { "Idempotency-Key": idempotencyKey } },
    }),
  );
}

export const roundsKey = (runId: string) => [...runsKey, "rounds", runId] as const;

export function roundsQuery(runId: string) {
  return queryOptions({
    queryKey: roundsKey(runId),
    queryFn: ({ signal }): Promise<AgentRound[]> =>
      unwrap(api.GET("/v1/runs/{run_id}/rounds", { params: { path: { run_id: runId } }, signal })),
  });
}

/** Finished agent runs only: the model's explanation of the round the run kept. */
export function explanationQuery(runId: string) {
  return queryOptions({
    queryKey: [...runsKey, "explanation", runId] as const,
    queryFn: async ({ signal }): Promise<string | null> =>
      (
        await unwrap(
          api.GET("/v1/runs/{run_id}/explanation", {
            params: { path: { run_id: runId } },
            signal,
          }),
        )
      ).explanation ?? null,
    staleTime: Infinity,
  });
}
