import { describe, expect, it } from "vitest";

import { aiDebugFromHttpBody } from "@/lib/debug/ai-debug";

describe("aiDebugFromHttpBody", () => {
  it("shows raw model text and finish reason for a failed (422) response", () => {
    const result = aiDebugFromHttpBody({
      error: "Model returned invalid JSON",
      raw: '{"experiences": [',
      debug: { content: '{"experiences": [', finishReason: "MAX_TOKENS" },
    });
    expect(result.modelOutput).toBe('{"experiences": [');
    expect(result.finishReason).toBe("MAX_TOKENS");
  });

  it("falls back to top-level raw when there is no debug block", () => {
    const result = aiDebugFromHttpBody({ raw: "not json" });
    expect(result.modelOutput).toBe("not json");
  });
});
