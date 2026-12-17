import { describe, expect, it } from "vitest";

import { isApplePlatform } from "./use-platform";

describe("isApplePlatform", () => {
  it.each([
    ["MacIntel", true],
    ["macOS", true],
    ["iPhone", true],
    ["iPad", true],
    ["Win32", false],
    ["Linux x86_64", false],
    ["", false],
  ])("%s → %s", (platform, expected) => {
    expect(isApplePlatform(platform)).toBe(expected);
  });
});
