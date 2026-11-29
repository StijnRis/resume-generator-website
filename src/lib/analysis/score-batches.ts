import { SCORE_BATCH_SIZE } from "@/lib/llm/schemas";

/**
 * Split a score payload into batches of at most `maxItems` scored items
 * (an experience counts as 1 + its bullets). Experiences and attributes are
 * never mixed in one batch. Other payload fields (job description) are kept.
 */
export function splitScorePayload(
  payload: Record<string, unknown>,
  maxItems: number = SCORE_BATCH_SIZE,
): Record<string, unknown>[] {
  const experiences = Array.isArray(payload.experiences)
    ? (payload.experiences as { bullets?: unknown[] }[])
    : [];
  const attributes = Array.isArray(payload.attributes)
    ? payload.attributes
    : [];
  const batches: Record<string, unknown>[] = [];

  let current: typeof experiences = [];
  let size = 0;
  for (const experience of experiences) {
    const weight = 1 + (experience.bullets?.length ?? 0);
    if (current.length > 0 && size + weight > maxItems) {
      batches.push({ ...payload, experiences: current, attributes: [] });
      current = [];
      size = 0;
    }
    current.push(experience);
    size += weight;
  }
  if (current.length > 0) {
    batches.push({ ...payload, experiences: current, attributes: [] });
  }

  for (let i = 0; i < attributes.length; i += maxItems) {
    batches.push({
      ...payload,
      experiences: [],
      attributes: attributes.slice(i, i + maxItems),
    });
  }
  return batches;
}
