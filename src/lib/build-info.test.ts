import { describe, expect, it } from "vitest";

import { formatBuildInfo } from "@/lib/build-info";

describe("formatBuildInfo", () => {
  it("formats the deploy time in UTC with a short commit", () => {
    expect(formatBuildInfo("2026-11-29T16:40:12.000Z", "312ed40abcdef")).toBe(
      "Last deployed 2026-11-29 16:40:12 UTC · 312ed40",
    );
  });

  it("omits the commit when unknown", () => {
    expect(formatBuildInfo("2026-11-29T16:40:12.000Z")).toBe(
      "Last deployed 2026-11-29 16:40:12 UTC",
    );
  });

  it("handles a missing or invalid time", () => {
    expect(formatBuildInfo(undefined)).toBe("Last deployed unknown");
    expect(formatBuildInfo("nope")).toBe("Last deployed unknown");
  });
});

describe("formatBuildInfo time zones", () => {
  it("shows date, time and seconds in the given time zone", () => {
    const text = formatBuildInfo(
      "2026-11-29T16:40:12.000Z",
      "312ed40",
      "Europe/Amsterdam",
    );
    expect(text).toContain("2026-11-29 17:40:12");
    expect(text).toContain("312ed40");
  });
});
