import type { ProgramDraft } from "@aiplc/ts-contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import type { LocalDraftCopy } from "@/lib/drafts/local-drafts";

import { forgetDraftSyncs, sharedDraftSync } from "./draft-registry";
import { AUTOSAVE_DELAY_MS, DraftSync, type DraftApi, RETRY_DELAY_MS } from "./draft-sync";

const V1 = { id: "v1", source: "PROGRAM Main\nEND_PROGRAM\n" };

function draft(revision: number, source: string, base: string | null = "v1"): ProgramDraft {
  return {
    project_id: "p",
    source,
    sha256: "0".repeat(64),
    size_bytes: source.length,
    base_program_id: base,
    revision,
    updated_at: `2026-12-18T10:${String(revision).padStart(2, "0")}:00Z`,
  };
}

function conflict(current: ProgramDraft | null): ApiError {
  return new ApiError({
    code: "conflict",
    message: "The draft changed elsewhere.",
    status: 409,
    retryable: false,
    requestId: null,
    details: [{ current }],
  });
}

/** A fake server: one draft, compare-and-set on revision, like runs.md §1a. */
class FakeServer implements DraftApi {
  draft: ProgramDraft | null = null;
  puts: { source: string; revision: number; base_program_id: string | null }[] = [];
  fail: ApiError | null = null;
  gate: Promise<void> | null = null;

  get = vi.fn(async () => this.draft);

  put = vi.fn(
    async (body: { source: string; base_program_id: string | null; revision: number }) => {
      this.puts.push(body);
      if (this.gate) await this.gate;
      if (this.fail) throw this.fail;
      if (body.revision !== (this.draft?.revision ?? 0)) throw conflict(this.draft);
      this.draft = draft(body.revision + 1, body.source, body.base_program_id);
      return this.draft;
    },
  );

  remove = vi.fn(async (revision: number) => {
    if (revision !== (this.draft?.revision ?? 0)) throw conflict(this.draft);
    this.draft = null;
  });
}

class FakeLocal {
  copy: LocalDraftCopy | null = null;
  read = vi.fn(async () => this.copy);
  write = vi.fn(async (copy: Omit<LocalDraftCopy, "userId" | "projectId">) => {
    this.copy = { ...copy, userId: "u", projectId: "p" };
  });
}

let server: FakeServer;
let local: FakeLocal;

function make(options: { autosave?: boolean; readOnly?: boolean } = {}) {
  return new DraftSync({
    api: server,
    local,
    autosave: options.autosave ?? true,
    readOnly: options.readOnly,
    now: () => 42,
  });
}

/** Let promises settle without moving the clock. */
async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeServer();
  local = new FakeLocal();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DraftSync loading", () => {
  it("opens the server draft first, else the latest version, else empty", async () => {
    server.draft = draft(3, "draft text");
    const a = make();
    await a.load(V1);
    expect(a.getSnapshot()).toMatchObject({ status: "ready", source: "draft text", revision: 3 });

    server.draft = null;
    const b = make();
    await b.load(V1);
    expect(b.getSnapshot()).toMatchObject({ source: V1.source, baseProgramId: "v1", revision: 0 });
    expect(b.getSnapshot().sync.kind).toBe("saved");

    const c = make();
    await c.load(null);
    expect(c.getSnapshot()).toMatchObject({ source: "", baseProgramId: null });
  });

  it("offers back a local copy that was never saved, and not one that was", async () => {
    server.draft = draft(2, "server");
    local.copy = {
      userId: "u",
      projectId: "p",
      source: "typed before the crash",
      baseProgramId: "v1",
      serverRevision: 2,
      synced: false,
      savedAt: 1,
    };
    const sync = make();
    await sync.load(V1);
    expect(sync.getSnapshot().recovery?.source).toBe("typed before the crash");
    expect(sync.getSnapshot().unsynced).toBe(true);

    sync.restoreRecovery();
    expect(sync.getSnapshot()).toMatchObject({ source: "typed before the crash", recovery: null });

    local.copy = { ...local.copy!, synced: true, source: "old but saved" };
    const other = make();
    await other.load(V1);
    expect(other.getSnapshot().recovery).toBeNull();
  });

  it("reports a failed load as an error", async () => {
    server.get.mockRejectedValueOnce(new TypeError("offline"));
    const sync = make();
    await sync.load(V1);
    expect(sync.getSnapshot()).toMatchObject({ status: "error" });
    expect(sync.getSnapshot().error?.code).toBe("network_error");
  });
});

describe("DraftSync autosave", () => {
  it("saves about one second after typing stops, with the revision it last saw", async () => {
    const sync = make();
    await sync.load(V1);
    sync.setSource("a");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    sync.setSource("ab");
    expect(sync.getSnapshot().sync.kind).toBe("saving");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(server.put).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await flushPromises();
    expect(server.puts).toEqual([{ source: "ab", base_program_id: "v1", revision: 0 }]);
    expect(sync.getSnapshot()).toMatchObject({ revision: 1, unsynced: false });
    expect(sync.getSnapshot().sync).toEqual({ kind: "saved", at: server.draft!.updated_at });

    sync.setSource("abc");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(server.puts.at(-1)).toMatchObject({ source: "abc", revision: 1 });
    expect(sync.getSnapshot().revision).toBe(2);
  });

  it("sends one request at a time; a newer edit waits for it", async () => {
    let open!: () => void;
    server.gate = new Promise((resolve) => (open = resolve));
    const sync = make();
    await sync.load(V1);
    sync.setSource("first");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    sync.setSource("second");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(server.puts).toHaveLength(1);

    server.gate = null;
    open();
    await flushPromises();
    vi.advanceTimersByTime(0);
    await flushPromises();
    expect(server.puts.map((p) => [p.source, p.revision])).toEqual([
      ["first", 0],
      ["second", 1],
    ]);
    expect(server.draft?.source).toBe("second");
  });

  it("writes every change to the local copy, and marks it synced once saved", async () => {
    const sync = make();
    await sync.load(V1);
    sync.setSource("x");
    await sync.settled();
    expect(local.copy).toMatchObject({ source: "x", synced: false, savedAt: 42 });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    await sync.settled();
    expect(local.copy).toMatchObject({ source: "x", synced: true, serverRevision: 1 });
  });

  it("with autosave off, sends nothing until flushed", async () => {
    const sync = make({ autosave: false });
    await sync.load(V1);
    sync.setSource("only here");
    vi.advanceTimersByTime(10 * AUTOSAVE_DELAY_MS);
    expect(server.put).not.toHaveBeenCalled();
    expect(sync.getSnapshot().sync.kind).toBe("local");
    expect(sync.getSnapshot().unsynced).toBe(true);

    await sync.flush();
    expect(server.puts).toHaveLength(1);
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });

  it("goes offline on a network failure and retries", async () => {
    const sync = make();
    await sync.load(V1);
    server.fail = ApiError.fromNetworkError(new TypeError("down"));
    sync.setSource("x");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(sync.getSnapshot().sync.kind).toBe("offline");

    server.fail = null;
    vi.advanceTimersByTime(RETRY_DELAY_MS);
    await flushPromises();
    expect(sync.getSnapshot().sync.kind).toBe("saved");
    expect(server.draft?.source).toBe("x");
  });

  it("shows the API's message when the draft is refused, and tries again after an edit", async () => {
    const sync = make();
    await sync.load(V1);
    server.fail = new ApiError({
      code: "payload_too_large",
      message: "The program is larger than 64 KiB.",
      status: 413,
      retryable: false,
      requestId: null,
    });
    sync.setSource("huge");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(sync.getSnapshot().sync).toEqual({
      kind: "refused",
      message: "The program is larger than 64 KiB.",
    });

    server.fail = null;
    sync.setSource("small");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });

  it("never changes a read-only (archived) draft", async () => {
    const sync = make({ readOnly: true });
    await sync.load(V1);
    sync.setSource("edit");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(sync.getSnapshot().source).toBe(V1.source);
    expect(server.put).not.toHaveBeenCalled();
  });
});

describe("DraftSync conflicts", () => {
  async function conflicted() {
    server.draft = draft(1, "base");
    const sync = make();
    await sync.load(V1);
    // Another tab saves revision 2.
    server.draft = draft(2, "from the other tab");
    sync.setSource("mine");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    return sync;
  }

  it("pauses on a stale revision and overwrites nothing", async () => {
    const sync = await conflicted();
    const state = sync.getSnapshot().sync;
    expect(state.kind).toBe("conflict");
    expect(state.kind === "conflict" && state.theirs?.source).toBe("from the other tab");
    expect(server.draft?.source).toBe("from the other tab");

    sync.setSource("mine, edited");
    vi.advanceTimersByTime(10 * AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(server.puts).toHaveLength(1);
    expect(sync.getSnapshot().sync.kind).toBe("conflict");
  });

  it("keeps mine by saving over the other copy with its revision", async () => {
    const sync = await conflicted();
    await sync.resolveConflict("mine");
    expect(server.puts.at(-1)).toMatchObject({ source: "mine", revision: 2 });
    expect(server.draft).toMatchObject({ source: "mine", revision: 3 });
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });

  it("uses the other copy without writing", async () => {
    const sync = await conflicted();
    await sync.resolveConflict("theirs");
    expect(sync.getSnapshot()).toMatchObject({ source: "from the other tab", revision: 2 });
    expect(sync.getSnapshot().sync.kind).toBe("saved");
    expect(server.puts).toHaveLength(1);
  });

  it("treats a draft discarded elsewhere as a conflict too", async () => {
    server.draft = draft(1, "base");
    const sync = make();
    await sync.load(V1);
    server.draft = null;
    sync.setSource("mine");
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await flushPromises();
    expect(sync.getSnapshot().sync).toEqual({ kind: "conflict", theirs: null });
    await sync.resolveConflict("mine");
    expect(server.draft).toMatchObject({ source: "mine", revision: 1 });
  });
});

describe("DraftSync versions and discarding", () => {
  it("moves an existing draft onto a newly saved version", async () => {
    server.draft = draft(1, "edited");
    const sync = make();
    await sync.load(V1);
    await sync.versionSaved({ id: "v2", source: "edited" });
    expect(server.puts.at(-1)).toEqual({ source: "edited", base_program_id: "v2", revision: 1 });
    expect(sync.getSnapshot()).toMatchObject({ baseProgramId: "v2", revision: 2 });
  });

  it("needs no draft when the editor equals the saved version", async () => {
    const sync = make({ autosave: false });
    await sync.load(V1);
    sync.setSource("new program");
    await sync.versionSaved({ id: "v2", source: "new program" });
    expect(server.put).not.toHaveBeenCalled();
    expect(sync.getSnapshot()).toMatchObject({ baseProgramId: "v2", unsynced: false });
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });

  it("discards back to the base version and deletes the server draft", async () => {
    server.draft = draft(4, "edited");
    const sync = make();
    await sync.load(V1);
    sync.loadVersion(V1);
    await sync.flush();
    await sync.discard();
    expect(server.draft).toBeNull();
    expect(sync.getSnapshot()).toMatchObject({ source: V1.source, revision: 0 });
    expect(sync.getSnapshot().sync.kind).toBe("saved");
  });
});

describe("DraftSync when its page is left", () => {
  it("sends a waiting edit at once with Autosave on", async () => {
    const sync = make();
    await sync.load(V1);
    sync.setSource("A");
    sync.leave();
    await vi.waitFor(() => expect(server.puts.map((p) => p.source)).toEqual(["A"]));
    await vi.waitFor(() => expect(sync.hasEdits()).toBe(false));
  });

  it("keeps the edit here, unsent, with Autosave off", async () => {
    const sync = make({ autosave: false });
    await sync.load(V1);
    expect(sync.hasEdits()).toBe(false);
    sync.setSource("A");
    sync.leave();
    expect(server.puts).toEqual([]);
    expect(sync.hasEdits()).toBe(true);
    expect(sync.getSnapshot().source).toBe("A");
  });

  it("is shared per user and project until the session ends", () => {
    const create = vi.fn(() => make());
    const first = sharedDraftSync("ada", "p1", create);
    expect(sharedDraftSync("ada", "p1", create)).toBe(first);
    expect(sharedDraftSync("ben", "p1", create)).not.toBe(first);
    expect(sharedDraftSync("ada", "p2", create)).not.toBe(first);
    forgetDraftSyncs();
    expect(sharedDraftSync("ada", "p1", create)).not.toBe(first);
    forgetDraftSyncs();
  });
});
