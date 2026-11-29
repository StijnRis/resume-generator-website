import {
  clampTen,
  combinedRawScore,
  durationScoreFromDates,
  formatDualScoreReason,
  mergedDurationScore,
  recencyFactor,
  recencyToTen,
  scaleRawToMax,
  RECENCY_HALF_LIFE_YEARS,
} from "@/lib/analysis/dual-score";
import {
  getAttributeById,
  getExperienceById,
} from "@/lib/biography/flat";
import type {
  Biography,
  BiographyAttribute,
  ExperienceBulletCandidate,
  HighLevelAnalysis,
  ScoreCombineMode,
  ScoreExperience,
  ScoreResponse,
} from "@/lib/types";

interface DualScored {
  relevance: number;
  relevance_reason?: string;
  impact: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
}

interface PendingDual {
  relevance: number;
  impact: number;
  uniqueness: number;
  uniqueness_reason?: string;
  recency: number;
  recencyTen: number;
  duration: number;
  durationTen: number;
  durationLabel: string;
  raw: number;
  reason: string;
}

function indexById<T extends { id: string }>(
  entries: T[] | undefined,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const entry of entries ?? []) {
    const id = String(entry.id ?? "").trim();
    if (id) map.set(id, entry);
  }
  return map;
}

function pendingFrom(
  scored: DualScored,
  recency: number,
  duration: { factor: number; ten: number; label: string },
  mode: ScoreCombineMode,
): PendingDual {
  const relevance = clampTen(scored.relevance);
  const impact = clampTen(scored.impact);
  const uniqueness =
    scored.uniqueness != null ? clampTen(scored.uniqueness) : 10;
  const recencyTen = recencyToTen(recency);
  return {
    relevance,
    impact,
    uniqueness,
    uniqueness_reason: scored.uniqueness_reason,
    recency,
    recencyTen,
    duration: duration.factor,
    durationTen: duration.ten,
    durationLabel: duration.label,
    raw: combinedRawScore(
      relevance,
      impact,
      uniqueness,
      recencyTen,
      duration.ten,
      mode,
    ),
    reason: formatDualScoreReason({
      ...scored,
      relevance,
      impact,
      uniqueness,
      recency: recencyTen,
      duration: duration.label ? duration.ten : undefined,
      durationLabel: duration.label || undefined,
    }),
  };
}

function attributeDate(item: BiographyAttribute | null): string | null {
  if (!item) return null;
  const date = String(item.date ?? "").trim();
  if (date) return date;
  const released = String(item.release_date ?? "").trim();
  return released || null;
}

function experienceRecency(
  biography: Biography,
  id: string,
  halfLifeYears: number,
): number {
  return recencyFactor(
    getExperienceById(biography, id)?.end_date,
    new Date(),
    halfLifeYears,
  );
}

function experienceDuration(biography: Biography, id: string) {
  const source = getExperienceById(biography, id);
  return durationScoreFromDates(source?.start_date, source?.end_date);
}

function maxRecency(values: number[]): number {
  if (values.length === 0) return 1;
  return Math.max(0, ...values);
}

function mergeExperienceRecency(
  biography: Biography,
  memberIds: string[],
  halfLifeYears: number,
): number {
  return maxRecency(
    memberIds.map((id) => experienceRecency(biography, id, halfLifeYears)),
  );
}

function mergeExperienceDuration(
  biography: Biography,
  memberIds: string[],
) {
  return mergedDurationScore(
    memberIds.map((id) => {
      const source = getExperienceById(biography, id);
      return { start: source?.start_date, end: source?.end_date };
    }),
  );
}

function attributeRecency(
  biography: Biography,
  id: string,
  halfLifeYears: number,
): number {
  return recencyFactor(
    attributeDate(getAttributeById(biography, id)),
    new Date(),
    halfLifeYears,
  );
}

function mergeAttributeRecency(
  biography: Biography,
  memberIds: string[],
  halfLifeYears: number,
): number {
  return maxRecency(
    memberIds.map((id) => attributeRecency(biography, id, halfLifeYears)),
  );
}

function applyBulletScores(
  bullets: ExperienceBulletCandidate[] | undefined,
  scored: ScoreExperience | undefined,
  recency: number,
  duration: { factor: number; ten: number; label: string },
  maxRaw: number,
  mode: ScoreCombineMode,
): ExperienceBulletCandidate[] {
  const list = bullets ?? [];
  const recencyTen = recencyToTen(recency);
  const scoredBullets = scored?.bullets ?? [];

  return list.map((bullet, index) => {
    const match = scoredBullets[index];
    if (!match) {
      return { ...bullet, recency: recencyTen, duration: duration.ten };
    }
    const pending = pendingFrom(match, recency, duration, mode);
    return {
      ...bullet,
      relevance: pending.relevance,
      relevance_reason: match.relevance_reason,
      impact: pending.impact,
      impact_reason: match.impact_reason,
      uniqueness: pending.uniqueness,
      uniqueness_reason: match.uniqueness_reason,
      recency: pending.recencyTen,
      duration: pending.durationTen,
      importance: scaleRawToMax(pending.raw, maxRaw),
    };
  });
}

export function expectedScoreIds(analysis: HighLevelAnalysis): {
  experienceIds: string[];
  attributeIds: string[];
} {
  const mergedExperienceIds = new Set(
    (analysis.experience_merges ?? []).flatMap((group) => group.member_ids),
  );
  const mergedAttributeIds = new Set(
    (analysis.attribute_merges ?? []).flatMap((group) => group.member_ids),
  );

  const experienceIds = [
    ...analysis.experience_analysis
      .map((item) => item.id)
      .filter((id) => id && !mergedExperienceIds.has(id)),
    ...(analysis.experience_merges ?? []).map((group) => group.id),
  ];
  const attributeIds = [
    ...analysis.attribute_analysis
      .map((item) => item.id)
      .filter((id) => id && !mergedAttributeIds.has(id)),
    ...(analysis.attribute_merges ?? []).map((group) => group.id),
  ];

  return { experienceIds, attributeIds };
}

export function missingScoreIds(
  analysis: HighLevelAnalysis,
  scores: ScoreResponse,
): { experienceIds: string[]; attributeIds: string[] } {
  const expected = expectedScoreIds(analysis);
  const scoredExperiences = new Set(
    (scores.experiences ?? []).map((entry) => String(entry.id ?? "").trim()),
  );
  const scoredAttributes = new Set(
    (scores.attributes ?? []).map((entry) => String(entry.id ?? "").trim()),
  );
  return {
    experienceIds: expected.experienceIds.filter(
      (id) => !scoredExperiences.has(id),
    ),
    attributeIds: expected.attributeIds.filter(
      (id) => !scoredAttributes.has(id),
    ),
  };
}

export function mergeScoreResponses(
  base: ScoreResponse,
  extra: ScoreResponse,
): ScoreResponse {
  const experiences = indexById(base.experiences ?? []);
  for (const entry of extra.experiences ?? []) {
    const id = String(entry.id ?? "").trim();
    if (id && !experiences.has(id)) experiences.set(id, entry);
  }
  const attributes = indexById(base.attributes ?? []);
  for (const entry of extra.attributes ?? []) {
    const id = String(entry.id ?? "").trim();
    if (id && !attributes.has(id)) attributes.set(id, entry);
  }
  return {
    experiences: [...experiences.values()],
    attributes: [...attributes.values()],
  };
}

export function applyScoreResponse(
  analysis: HighLevelAnalysis,
  scores: ScoreResponse,
  biography: Biography,
  mode: ScoreCombineMode = "product",
  halfLifeYears: number = RECENCY_HALF_LIFE_YEARS,
): HighLevelAnalysis {
  const byExperience = indexById(scores.experiences);
  const byAttribute = indexById(scores.attributes);
  const attributeDuration = { factor: 1, ten: 10, label: "" };

  const raws: number[] = [];
  const remember = (raw: number) => {
    raws.push(raw);
  };

  const experiencePending = new Map<string, PendingDual>();
  const experienceRecencies = new Map<string, number>();
  const experienceDurations = new Map<
    string,
    { factor: number; ten: number; label: string }
  >();
  for (const item of analysis.experience_analysis) {
    const recency = experienceRecency(biography, item.id, halfLifeYears);
    const duration = experienceDuration(biography, item.id);
    experienceRecencies.set(item.id, recency);
    experienceDurations.set(item.id, duration);
    const scored = byExperience.get(item.id);
    if (!scored) continue;
    const pending = pendingFrom(scored, recency, duration, mode);
    experiencePending.set(item.id, pending);
    remember(pending.raw);
    for (const bullet of scored.bullets ?? []) {
      remember(
        combinedRawScore(
          bullet.relevance,
          bullet.impact,
          bullet.uniqueness ?? 10,
          recencyToTen(recency),
          duration.ten,
          mode,
        ),
      );
    }
  }

  const mergePending = new Map<string, PendingDual>();
  const mergeRecencies = new Map<string, number>();
  const mergeDurations = new Map<
    string,
    { factor: number; ten: number; label: string }
  >();
  for (const group of analysis.experience_merges ?? []) {
    const recency = mergeExperienceRecency(biography, group.member_ids, halfLifeYears);
    const duration = mergeExperienceDuration(biography, group.member_ids);
    mergeRecencies.set(group.id, recency);
    mergeDurations.set(group.id, duration);
    const scored = byExperience.get(group.id);
    if (!scored) continue;
    const pending = pendingFrom(scored, recency, duration, mode);
    mergePending.set(group.id, pending);
    remember(pending.raw);
    for (const bullet of scored.bullets ?? []) {
      remember(
        combinedRawScore(
          bullet.relevance,
          bullet.impact,
          bullet.uniqueness ?? 10,
          recencyToTen(recency),
          duration.ten,
          mode,
        ),
      );
    }
  }

  const attributePending = new Map<string, PendingDual>();
  const attributeRecencies = new Map<string, number>();
  for (const item of analysis.attribute_analysis) {
    const recency = attributeRecency(biography, item.id, halfLifeYears);
    attributeRecencies.set(item.id, recency);
    const scored = byAttribute.get(item.id);
    if (!scored) continue;
    const pending = pendingFrom(scored, recency, attributeDuration, mode);
    attributePending.set(item.id, pending);
    remember(pending.raw);
  }

  const attributeMergePending = new Map<string, PendingDual>();
  const attributeMergeRecencies = new Map<string, number>();
  for (const group of analysis.attribute_merges ?? []) {
    const recency = mergeAttributeRecency(biography, group.member_ids, halfLifeYears);
    attributeMergeRecencies.set(group.id, recency);
    const scored = byAttribute.get(group.id);
    if (!scored) continue;
    const pending = pendingFrom(scored, recency, attributeDuration, mode);
    attributeMergePending.set(group.id, pending);
    remember(pending.raw);
  }

  const maxRaw = Math.max(0, ...raws);

  return {
    ...analysis,
    experience_analysis: analysis.experience_analysis.map((item) => {
      const recencyTen = recencyToTen(
        experienceRecencies.get(item.id) ??
          experienceRecency(biography, item.id, halfLifeYears),
      );
      const duration =
        experienceDurations.get(item.id) ??
        experienceDuration(biography, item.id);
      const pending = experiencePending.get(item.id);
      const scored = byExperience.get(item.id);
      if (!pending) {
        return { ...item, recency: recencyTen, duration: duration.ten };
      }
      return {
        ...item,
        relevance: pending.relevance,
        relevance_reason: scored?.relevance_reason,
        impact: pending.impact,
        impact_reason: scored?.impact_reason,
        uniqueness: pending.uniqueness,
        uniqueness_reason: scored?.uniqueness_reason,
        recency: pending.recencyTen,
        duration: pending.durationTen,
        relevance_score: scaleRawToMax(pending.raw, maxRaw),
        reason: pending.reason,
        bullets: applyBulletScores(
          item.bullets,
          scored,
          experienceRecencies.get(item.id) ?? 1,
          duration,
          maxRaw,
          mode,
        ),
      };
    }),
    experience_merges: (analysis.experience_merges ?? []).map((group) => {
      const recencyTen = recencyToTen(
        mergeRecencies.get(group.id) ??
          mergeExperienceRecency(biography, group.member_ids, halfLifeYears),
      );
      const duration =
        mergeDurations.get(group.id) ??
        mergeExperienceDuration(biography, group.member_ids);
      const pending = mergePending.get(group.id);
      const scored = byExperience.get(group.id);
      if (!pending) {
        return { ...group, recency: recencyTen, duration: duration.ten };
      }
      return {
        ...group,
        relevance: pending.relevance,
        relevance_reason: scored?.relevance_reason,
        impact: pending.impact,
        impact_reason: scored?.impact_reason,
        uniqueness: pending.uniqueness,
        uniqueness_reason: scored?.uniqueness_reason,
        recency: pending.recencyTen,
        duration: pending.durationTen,
        relevance_score: scaleRawToMax(pending.raw, maxRaw),
        score_reason: pending.reason,
        bullets: applyBulletScores(
          group.bullets,
          scored,
          mergeRecencies.get(group.id) ?? 1,
          duration,
          maxRaw,
          mode,
        ),
      };
    }),
    attribute_analysis: analysis.attribute_analysis.map((item) => {
      const recencyTen = recencyToTen(
        attributeRecencies.get(item.id) ??
          attributeRecency(biography, item.id, halfLifeYears),
      );
      const pending = attributePending.get(item.id);
      const scored = byAttribute.get(item.id);
      if (!pending) {
        return { ...item, recency: recencyTen };
      }
      return {
        ...item,
        relevance: pending.relevance,
        relevance_reason: scored?.relevance_reason,
        impact: pending.impact,
        impact_reason: scored?.impact_reason,
        uniqueness: pending.uniqueness,
        uniqueness_reason: scored?.uniqueness_reason,
        recency: pending.recencyTen,
        duration: pending.durationTen,
        relevance_score: scaleRawToMax(pending.raw, maxRaw),
        reason: pending.reason,
      };
    }),
    attribute_merges: (analysis.attribute_merges ?? []).map((group) => {
      const recencyTen = recencyToTen(
        attributeMergeRecencies.get(group.id) ??
          mergeAttributeRecency(biography, group.member_ids, halfLifeYears),
      );
      const pending = attributeMergePending.get(group.id);
      const scored = byAttribute.get(group.id);
      if (!pending) {
        return { ...group, recency: recencyTen };
      }
      return {
        ...group,
        relevance: pending.relevance,
        relevance_reason: scored?.relevance_reason,
        impact: pending.impact,
        impact_reason: scored?.impact_reason,
        uniqueness: pending.uniqueness,
        uniqueness_reason: scored?.uniqueness_reason,
        recency: pending.recencyTen,
        duration: pending.durationTen,
        relevance_score: scaleRawToMax(pending.raw, maxRaw),
        score_reason: pending.reason,
      };
    }),
  };
}

function rawFromStored(
  item: {
    relevance?: number;
    impact?: number;
    uniqueness?: number;
    recency?: number;
    duration?: number;
  },
  mode: ScoreCombineMode,
): number | null {
  if (item.relevance == null || item.impact == null) return null;
  return combinedRawScore(
    item.relevance,
    item.impact,
    item.uniqueness ?? 10,
    item.recency ?? 10,
    item.duration ?? 10,
    mode,
  );
}

/** Update stored recency from dates using the given half-life (years). */
export function recomputeAnalysisRecency(
  analysis: HighLevelAnalysis,
  biography: Biography,
  halfLifeYears: number,
): HighLevelAnalysis {
  return {
    ...analysis,
    experience_analysis: analysis.experience_analysis.map((item) => {
      const recency = recencyToTen(
        experienceRecency(biography, item.id, halfLifeYears),
      );
      return {
        ...item,
        recency,
        bullets: (item.bullets ?? []).map((bullet) => ({
          ...bullet,
          recency,
        })),
      };
    }),
    experience_merges: (analysis.experience_merges ?? []).map((group) => {
      const recency = recencyToTen(
        mergeExperienceRecency(biography, group.member_ids, halfLifeYears),
      );
      return {
        ...group,
        recency,
        bullets: (group.bullets ?? []).map((bullet) => ({
          ...bullet,
          recency,
        })),
      };
    }),
    attribute_analysis: analysis.attribute_analysis.map((item) => ({
      ...item,
      recency: recencyToTen(
        attributeRecency(biography, item.id, halfLifeYears),
      ),
    })),
    attribute_merges: (analysis.attribute_merges ?? []).map((group) => ({
      ...group,
      recency: recencyToTen(
        mergeAttributeRecency(biography, group.member_ids, halfLifeYears),
      ),
    })),
  };
}

/** Recompute 0–100 importance from stored 0–10 factors. Top item becomes 100. */
export function rescaleAnalysisImportance(
  analysis: HighLevelAnalysis,
  mode: ScoreCombineMode,
): HighLevelAnalysis {
  const raws: number[] = [];
  const remember = (raw: number | null) => {
    if (raw != null) raws.push(raw);
  };

  for (const item of analysis.experience_analysis) {
    remember(rawFromStored(item, mode));
    for (const bullet of item.bullets ?? []) remember(rawFromStored(bullet, mode));
  }
  for (const group of analysis.experience_merges ?? []) {
    remember(rawFromStored(group, mode));
    for (const bullet of group.bullets ?? []) remember(rawFromStored(bullet, mode));
  }
  for (const item of analysis.attribute_analysis) {
    remember(rawFromStored(item, mode));
  }
  for (const group of analysis.attribute_merges ?? []) {
    remember(rawFromStored(group, mode));
  }

  const maxRaw = Math.max(0, ...raws);
  const scaled = (item: Parameters<typeof rawFromStored>[0], current: number) => {
    const raw = rawFromStored(item, mode);
    return raw != null ? scaleRawToMax(raw, maxRaw) : current;
  };

  return {
    ...analysis,
    experience_analysis: analysis.experience_analysis.map((item) => ({
      ...item,
      relevance_score: scaled(item, item.relevance_score),
      bullets: (item.bullets ?? []).map((bullet) => ({
        ...bullet,
        importance: scaled(bullet, bullet.importance ?? 0),
      })),
    })),
    experience_merges: (analysis.experience_merges ?? []).map((group) => ({
      ...group,
      relevance_score: scaled(group, group.relevance_score ?? 0),
      bullets: (group.bullets ?? []).map((bullet) => ({
        ...bullet,
        importance: scaled(bullet, bullet.importance ?? 0),
      })),
    })),
    attribute_analysis: analysis.attribute_analysis.map((item) => ({
      ...item,
      relevance_score: scaled(item, item.relevance_score),
    })),
    attribute_merges: (analysis.attribute_merges ?? []).map((group) => ({
      ...group,
      relevance_score: scaled(group, group.relevance_score ?? 0),
    })),
  };
}
