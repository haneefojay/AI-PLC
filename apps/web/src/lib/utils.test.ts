import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("drops falsy values and lets later utilities win", () => {
    expect(cn("px-2 py-1", false && "hidden", undefined, "px-4")).toBe("py-1 px-4");
  });
});
