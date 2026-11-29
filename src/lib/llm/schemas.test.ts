import { describe, expect, it } from "vitest";

import { scoreResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";

const scores = { relevance: 5, impact: 4, uniqueness: 3 };

describe("scoreResponseSchema", () => {
  const props = scoreResponseSchema.properties;
  const experience = props.experiences.items;
  const bullet = experience.properties.bullets.items;
  const attribute = props.attributes.items;

  it("asks for reasons on experiences only", () => {
    expect(experience.required).toContain("relevance_reason");
    expect(Object.keys(bullet.properties)).not.toContain("relevance_reason");
    expect(Object.keys(attribute.properties)).not.toContain("impact_reason");
  });

  it("has no maxItems: nested array limits make Gemini reject the schema (too many states)", () => {
    expect(JSON.stringify(scoreResponseSchema)).not.toContain("maxItems");
  });
});

describe("scores validation", () => {
  it("accepts bullets and attributes without reasons", () => {
    const result = validateWithSchema("scores", {
      experiences: [
        {
          id: "e1",
          ...scores,
          relevance_reason: "a",
          impact_reason: "b",
          uniqueness_reason: "c",
          bullets: [scores],
        },
      ],
      attributes: [{ id: "a1", ...scores }],
    });
    expect(result.valid).toBe(true);
  });
});

describe("scores validation caps", () => {
  it("rejects more bullets than the server-side cap", () => {
    const bullets = Array.from({ length: 16 }, () => scores);
    const result = validateWithSchema("scores", {
      experiences: [
        {
          id: "e1",
          ...scores,
          relevance_reason: "a",
          impact_reason: "b",
          uniqueness_reason: "c",
          bullets,
        },
      ],
      attributes: [],
    });
    expect(result.valid).toBe(false);
  });
});
