import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { cn, TEXT_SIZES } from "./utils";

describe("cn", () => {
  it("drops falsy values and lets later utilities win", () => {
    expect(cn("px-2 py-1", false && "hidden", undefined, "px-4")).toBe("py-1 px-4");
  });

  it("knows every size of the type scale in globals.css", () => {
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    const sizes = [...css.matchAll(/^\s*--text-([a-z]+(?:-[a-z]+)*):/gm)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(0);
    expect([...TEXT_SIZES].sort()).toEqual([...new Set(sizes)].sort());
  });

  it("keeps a size and a colour given together, in either order", () => {
    expect(cn("text-label-md text-fg")).toBe("text-label-md text-fg");
    expect(cn("text-primary-fg", "text-label-sm")).toBe("text-primary-fg text-label-sm");
    expect(cn("text-label-md text-fg", "text-body-sm")).toBe("text-fg text-body-sm");
    expect(cn("text-body-sm text-fg", "text-danger-text")).toBe("text-body-sm text-danger-text");
  });
});
