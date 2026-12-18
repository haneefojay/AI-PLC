import { describe, expect, it } from "vitest";

import { formatDate, relativeTime } from "./time";

const NOW = Date.parse("2026-12-18T12:00:00Z");

describe("relativeTime", () => {
  it("reads naturally for recent times", () => {
    expect(relativeTime("2026-12-18T11:59:30Z", NOW)).toBe("just now");
    expect(relativeTime("2026-12-18T11:55:00Z", NOW)).toBe("5 minutes ago");
    expect(relativeTime("2026-12-18T09:00:00Z", NOW)).toBe("3 hours ago");
    expect(relativeTime("2026-12-17T12:00:00Z", NOW)).toBe("yesterday");
    expect(relativeTime("2026-12-04T12:00:00Z", NOW)).toBe("2 weeks ago");
  });

  it("falls back to the date for old or unknown times", () => {
    expect(relativeTime("2026-10-01T12:00:00Z", NOW)).toBe(formatDate("2026-10-01T12:00:00Z"));
    expect(relativeTime("2026-12-18T11:55:00Z", 0)).toBe(formatDate("2026-12-18T11:55:00Z"));
  });
});
