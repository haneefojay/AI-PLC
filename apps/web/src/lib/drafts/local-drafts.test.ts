import "fake-indexeddb/auto";

import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import {
  clearLocalCopies,
  hasUnsyncedLocalCopies,
  LOCAL_COPY_MAX_AGE_MS,
  listLocalCopies,
  type LocalDraftCopy,
  purgeOldLocalCopies,
  readLocalCopy,
  removeLocalCopy,
  resetLocalDraftsForTests,
  writeLocalCopy,
} from "./local-drafts";

function copy(overrides: Partial<LocalDraftCopy> = {}): LocalDraftCopy {
  return {
    userId: "user-a",
    projectId: "project-1",
    source: "PROGRAM Main\nEND_PROGRAM\n",
    baseProgramId: null,
    serverRevision: 0,
    synced: false,
    savedAt: 1_000,
    ...overrides,
  };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetLocalDraftsForTests();
});

describe("local recovery copies", () => {
  it("keeps one copy per user and project, read back only for that user", async () => {
    await writeLocalCopy(copy());
    await writeLocalCopy(copy({ source: "newer" }));
    await writeLocalCopy(copy({ userId: "user-b", source: "someone else" }));

    expect((await readLocalCopy("user-a", "project-1"))?.source).toBe("newer");
    expect((await readLocalCopy("user-b", "project-1"))?.source).toBe("someone else");
    expect(await readLocalCopy("user-a", "project-2")).toBeNull();
    expect(await listLocalCopies()).toHaveLength(2);

    await removeLocalCopy("user-a", "project-1");
    expect(await readLocalCopy("user-a", "project-1")).toBeNull();
  });

  it("reports only copies the server does not have as unsynced", async () => {
    await writeLocalCopy(copy({ synced: true }));
    expect(await hasUnsyncedLocalCopies()).toBe(false);
    await writeLocalCopy(copy({ projectId: "project-2", synced: false }));
    expect(await hasUnsyncedLocalCopies()).toBe(true);
  });

  it("clears every copy on sign-out", async () => {
    await writeLocalCopy(copy());
    await writeLocalCopy(copy({ userId: "user-b" }));
    await clearLocalCopies();
    expect(await listLocalCopies()).toEqual([]);
  });

  it("deletes copies older than seven days when the app starts", async () => {
    const now = 10 * LOCAL_COPY_MAX_AGE_MS;
    await writeLocalCopy(copy({ savedAt: now - LOCAL_COPY_MAX_AGE_MS - 1 }));
    await writeLocalCopy(copy({ projectId: "project-2", savedAt: now - LOCAL_COPY_MAX_AGE_MS }));
    expect(await purgeOldLocalCopies(now)).toBe(1);
    expect((await listLocalCopies()).map((c) => c.projectId)).toEqual(["project-2"]);
  });

  it("behaves as empty storage when IndexedDB is unavailable", async () => {
    // @ts-expect-error: simulating a browser without IndexedDB
    delete globalThis.indexedDB;
    resetLocalDraftsForTests();
    expect(await writeLocalCopy(copy())).toBe(false);
    expect(await readLocalCopy("user-a", "project-1")).toBeNull();
    expect(await hasUnsyncedLocalCopies()).toBe(false);
    await expect(clearLocalCopies()).resolves.toBeUndefined();
  });
});
