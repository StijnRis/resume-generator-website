import { describe, expect, it } from "vitest";

import { splitScorePayload } from "@/lib/analysis/score-batches";

const exp = (id: string, bullets: number) => ({
  id,
  title: id,
  bullets: Array.from({ length: bullets }, (_, i) => `b${i}`),
});
const attr = (id: string) => ({ id, type: "skills", name: id });

describe("splitScorePayload", () => {
  it("returns no batches for an empty payload", () => {
    expect(splitScorePayload({ job_description: "x", experiences: [], attributes: [] }, 10)).toEqual([]);
  });

  it("keeps the job description in every batch and never mixes experiences with attributes", () => {
    const batches = splitScorePayload(
      {
        job_description: "jd",
        experiences: [exp("a", 5), exp("b", 5), exp("c", 5)],
        attributes: [attr("x"), attr("y"), attr("z")],
      },
      12,
    );
    expect(batches.every((b) => b.job_description === "jd")).toBe(true);
    for (const b of batches) {
      const e = (b.experiences as unknown[]).length;
      const a = (b.attributes as unknown[]).length;
      expect(e === 0 || a === 0).toBe(true);
    }
    const ids = batches.flatMap((b) => [
      ...(b.experiences as { id: string }[]).map((x) => x.id),
      ...(b.attributes as { id: string }[]).map((x) => x.id),
    ]);
    expect(ids.sort()).toEqual(["a", "b", "c", "x", "y", "z"]);
  });

  it("weights an experience by 1 + its bullets", () => {
    const batches = splitScorePayload(
      { experiences: [exp("a", 5), exp("b", 5)], attributes: [] },
      7,
    );
    expect(batches).toHaveLength(2);
  });

  it("chunks attributes by batch size", () => {
    const attributes = Array.from({ length: 25 }, (_, i) => attr(`a${i}`));
    const batches = splitScorePayload({ experiences: [], attributes }, 10);
    expect(batches.map((b) => (b.attributes as unknown[]).length)).toEqual([10, 10, 5]);
  });
});
