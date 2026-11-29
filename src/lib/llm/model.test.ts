import { afterEach, describe, expect, it, vi } from "vitest";

import { getModel } from "@/lib/llm/server";

describe("getModel", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reads the model from GEMINI_MODEL", () => {
    vi.stubEnv("GEMINI_MODEL", "my-model");
    expect(getModel()).toBe("my-model");
  });

  it("throws when GEMINI_MODEL is not set (no default)", () => {
    vi.stubEnv("GEMINI_MODEL", "");
    expect(() => getModel()).toThrow(/GEMINI_MODEL/);
  });
});
