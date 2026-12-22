import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { InterruptedReplyError, readEvents } from "@/lib/api/spec";

import { CONVEYOR, specState } from "./spec-fixture";
import { renameTag } from "./spec-model";
import { SPEC_SAVE_DELAY_MS, SpecSync, type SpecApi } from "./spec-sync";

const turn = (role: "user" | "assistant", text: string) => ({
  role,
  text,
  created_at: "2026-12-22T09:00:00Z",
});
const refusal = (status: number, code: string, message = "Refused.") =>
  new ApiError({ code, message, status, retryable: false, requestId: null });

function setup(state = specState()) {
  const server = { state };
  const api = {
    get: vi.fn(async () => structuredClone(server.state)),
    patch: vi.fn(async (body: Parameters<SpecApi["patch"]>[0]) => {
      if (body.revision !== server.state.revision) throw refusal(409, "conflict");
      server.state = {
        ...server.state,
        revision: body.revision + 1,
        draft: body.draft,
        plant_id: body.plant_id !== undefined ? body.plant_id : server.state.plant_id,
      };
      return structuredClone(server.state);
    }),
    confirm: vi.fn(),
    send: vi.fn(),
  };
  return { api, server, sync: new SpecSync(api as unknown as SpecApi) };
}
const settle = (ms = SPEC_SAVE_DELAY_MS) => vi.advanceTimersByTimeAsync(ms);
const tag = (value: string) => (draft: typeof CONVEYOR) => renameTag(draft, 2, value);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("editing", () => {
  it("sends one request once typing stops, on the revision last seen", async () => {
    const { api, sync } = setup();
    await sync.load();
    sync.edit(tag("B"));
    await settle(500);
    sync.edit(tag("BELT"));
    await settle(500);
    expect(api.patch).not.toHaveBeenCalled();
    expect(sync.getSnapshot().sync.kind).toBe("saving");
    await settle();
    expect(api.patch).toHaveBeenCalledOnce();
    expect(api.patch.mock.calls[0]![0]).toMatchObject({ revision: 1, plant_id: null });
    expect(sync.getSnapshot()).toMatchObject({ sync: { kind: "saved" }, server: { revision: 2 } });
  });

  it("keeps what was typed while a save was on its way", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    sync.edit(tag("BELT"));
    await vi.advanceTimersByTimeAsync(SPEC_SAVE_DELAY_MS - 1);
    const saving = sync.flush();
    sync.edit(tag("BELT_2"));
    await saving;
    await settle();
    expect(server.state.draft!.io[2]!.tag).toBe("BELT_2");
    expect(sync.getSnapshot().draft!.io[2]!.tag).toBe("BELT_2");
    expect(api.patch.mock.calls.map(([b]) => b.revision)).toEqual([1, 2]);
  });

  it("does not send a draft the API would refuse, and says so", async () => {
    const { api, sync } = setup();
    await sync.load();
    sync.edit(tag("not a tag"));
    await settle(5000);
    expect(api.patch).not.toHaveBeenCalled();
    expect(sync.getSnapshot().sync.kind).toBe("blocked");
    expect(await sync.send("hello")).toBe(false);
    expect(api.send).not.toHaveBeenCalled();
  });

  it("never overwrites a newer draft without a choice", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    server.state = specState({ revision: 5, draft: tag("THEIRS")(CONVEYOR) });
    sync.edit(tag("MINE"));
    await settle();
    expect(sync.getSnapshot().sync.kind).toBe("conflict");
    sync.edit(tag("IGNORED"));
    await settle(10_000);
    expect(server.state.draft!.io[2]!.tag).toBe("THEIRS");
    expect(api.patch).toHaveBeenCalledOnce();

    sync.resolveConflict("mine");
    await settle();
    expect(server.state.draft!.io[2]!.tag).toBe("MINE");
  });

  it("takes the newer draft when that is the choice", async () => {
    const { server, sync } = setup();
    await sync.load();
    server.state = specState({ revision: 5, draft: tag("THEIRS")(CONVEYOR) });
    sync.edit(tag("MINE"));
    await settle();
    sync.resolveConflict("theirs");
    expect(sync.getSnapshot()).toMatchObject({ sync: { kind: "saved" }, server: { revision: 5 } });
    expect(sync.getSnapshot().draft!.io[2]!.tag).toBe("THEIRS");
  });

  it("sends the edit again when the API was not reached", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    api.patch.mockRejectedValueOnce(ApiError.fromNetworkError(new Error("down")));
    sync.edit(tag("BELT"));
    await settle();
    expect(sync.getSnapshot().sync.kind).toBe("offline");
    await settle(5000);
    expect(server.state.draft!.io[2]!.tag).toBe("BELT");
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });

  it("sends a plant choice with the draft, and keeps it here before there is one", async () => {
    const { api, sync } = setup();
    await sync.load();
    sync.choosePlant("tank");
    await settle(0);
    expect(api.patch.mock.calls[0]![0].plant_id).toBe("tank");

    const empty = setup(specState({ draft: null }));
    await empty.sync.load();
    empty.sync.choosePlant("tank");
    await settle();
    expect(empty.api.patch).not.toHaveBeenCalled();
    await empty.sync.load();
    expect(empty.sync.getSnapshot().plantId).toBe("tank");
  });
});

describe("messages", () => {
  it("sends waiting edits first, then shows the stored turn", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    sync.edit(tag("BELT"));
    api.send.mockImplementation(async (body, onText) => {
      expect(server.state.draft!.io[2]!.tag).toBe("BELT");
      onText("Do");
      expect(sync.getSnapshot().pending).toEqual({ message: "hi", reply: "Do" });
      sync.edit(tag("LATE")); // editing waits for the reply
      server.state = {
        ...server.state,
        revision: 3,
        messages: [turn("user", "hi"), turn("assistant", "Done")],
      };
      return { revision: body.revision + 1 };
    });
    expect(await sync.send(" hi ")).toBe(true);
    expect(sync.getSnapshot()).toMatchObject({ pending: null, failure: null, lastReply: "Done" });
    expect(sync.getSnapshot().draft!.io[2]!.tag).toBe("BELT");
  });

  it("finds a turn that was stored although the stream dropped", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    api.send.mockImplementation(async () => {
      server.state = {
        ...server.state,
        revision: 2,
        messages: [turn("user", "hi"), turn("assistant", "Ok")],
      };
      throw new InterruptedReplyError();
    });
    expect(await sync.send("hi")).toBe(true);
    expect(sync.getSnapshot().failure).toBeNull();
  });

  it("keeps the text when nothing was stored", async () => {
    const { api, sync } = setup();
    await sync.load();
    api.send.mockRejectedValue(new InterruptedReplyError());
    expect(await sync.send("hi")).toBe(false);
    expect(sync.getSnapshot()).toMatchObject({
      pending: null,
      failure: { message: "hi", why: { kind: "interrupted" } },
    });
  });

  it("passes the safe code of a failed reply on", async () => {
    const { api, sync } = setup();
    await sync.load();
    api.send.mockResolvedValue({ code: "budget_exhausted" });
    await sync.send("hi");
    expect(sync.getSnapshot().failure!.why).toEqual({ kind: "code", code: "budget_exhausted" });
  });
});

describe("confirm", () => {
  it("puts a refusal at its cell", async () => {
    const { api, sync } = setup();
    await sync.load();
    api.confirm.mockRejectedValue(
      refusal(422, "validation_error", "spec-bench: assertions/A1: unknown signal 'PUMP'"),
    );
    expect(await sync.confirm()).toBeNull();
    expect(sync.getSnapshot().problems).toEqual([
      { path: "assertions.0.expression", message: "unknown signal 'PUMP'", blocks: "confirm" },
    ]);
    sync.edit((d) => ({ ...d, steps: ["Another"] }));
    expect(sync.getSnapshot().problems).toEqual([]);
  });

  it("sends the last edit before confirming", async () => {
    const { api, server, sync } = setup();
    await sync.load();
    sync.edit(tag("BELT"));
    api.confirm.mockImplementation(async (revision: number) => {
      expect(revision).toBe(2);
      expect(server.state.draft!.io[2]!.tag).toBe("BELT");
      return { id: "v1" };
    });
    expect(await sync.confirm()).toEqual({ id: "v1" });
  });
});

describe("readEvents", () => {
  const read = async (...chunks: Uint8Array[]) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const events = [];
    for await (const event of readEvents(body)) events.push(event);
    return events;
  };
  const bytes = new TextEncoder().encode(
    ': ping\n\ndata: {"type":"delta","text":"Größe — ok"}\n\ndata: {"type":"done","revision":2}\n\n',
  );

  it("reads events split at any byte, inside a character too", async () => {
    const whole = await read(bytes);
    expect(whole).toEqual([
      { type: "delta", text: "Größe — ok" },
      { type: "done", revision: 2 },
    ]);
    for (let i = 1; i < bytes.length; i++) {
      expect(await read(bytes.slice(0, i), bytes.slice(i))).toEqual(whole);
    }
  });

  it("drops an event that was cut off", async () => {
    expect(await read(bytes.slice(0, bytes.length - 6))).toHaveLength(1);
  });
});
