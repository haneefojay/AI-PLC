import { describe, expect, it } from "vitest";

import { isThemePreference, resolveTheme, themeInitScript, THEME_STORAGE_KEY } from "./theme";

describe("resolveTheme", () => {
  it("follows the system only for the system preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("isThemePreference", () => {
  it("accepts only known values (localStorage is untrusted)", () => {
    expect(["system", "light", "dark"].every(isThemePreference)).toBe(true);
    expect(isThemePreference("blue")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });
});

describe("themeInitScript", () => {
  it("is valid JavaScript that reads the shared storage key", () => {
    expect(() => new Function(themeInitScript)).not.toThrow();
    expect(themeInitScript).toContain(JSON.stringify(THEME_STORAGE_KEY));
  });
});
