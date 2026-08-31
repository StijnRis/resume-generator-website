import {
  formatDurationUsed,
  formatMergedDurationUsed,
  isOngoingExperience,
  spanYears,
  yearsBeforeNow,
} from "@/lib/formatting/dates";
import type { ScoreCombineMode } from "@/lib/types";

export type { ScoreCombineMode };

export const SCORE_COMBINE_OPTIONS: {
  id: ScoreCombineMode;
  label: string;
  formula: string;
}[] = [
  {
    id: "product",
    label: "Multiply all factors",
    formula: "Relevance × Impact × Uniqueness × Recency × Duration",
  },
  {
    id: "average",
    label: "Average all factors",
    formula:
      "(Relevance + Impact + Uniqueness + Recency + Duration) / 5",
  },
  {
    id: "relevanceImpactTimesRest",
    label: "(Relevance × Impact) × (Recency + Uniqueness + Duration)",
    formula: "(Relevance × Impact) × (Recency + Uniqueness + Duration)",
  },
];

/** Clamp a 0–10 dual-score component. 0 is valid; do not coerce missing to 1. */
export function clampTen(value: number): number {
  return Math.min(10, Math.max(0, Math.round(Number(value) || 0)));
}

/** Half-life in years: recency is 1 when ongoing, 0.5 at this age. */
export const RECENCY_HALF_LIFE_YEARS = 8;

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

export function clampRecency(value: number): number {
  return clampUnit(value);
}

/** Display recency on the same 0–10 scale as relevance and impact. */
export function recencyToTen(recency: number): number {
  return Math.round(clampUnit(recency) * 10);
}

/** Exponential recency: 1 if ongoing / missing end, 0.5 at one half-life. */
export function recencyFactor(
  endDate?: string | null,
  now = new Date(),
  halfLifeYears: number = RECENCY_HALF_LIFE_YEARS,
): number {
  if (isOngoingExperience(endDate)) return 1;
  const years = yearsBeforeNow(endDate, now);
  if (years <= 0) return 1;
  const halfLife =
    Number.isFinite(halfLifeYears) && halfLifeYears > 0
      ? halfLifeYears
      : RECENCY_HALF_LIFE_YEARS;
  return Math.pow(0.5, years / halfLife);
}

/**
 * Default recency half-life from the biography: half the span from the
 * earliest start date to now, clamped to 2–10 years.
 * min(10, max(2, (now − first date) / 2))
 */
export function recencyHalfLifeFromBiography(
  biography: { experiences?: { start_date?: string | null }[] },
  now = new Date(),
): number {
  let oldestYears = 0;
  for (const item of biography.experiences ?? []) {
    const start = String(item.start_date ?? "").trim();
    if (!start) continue;
    oldestYears = Math.max(oldestYears, yearsBeforeNow(start, now));
  }
  if (oldestYears <= 0) return RECENCY_HALF_LIFE_YEARS;
  const halfLife = oldestYears / 2;
  return Math.round(Math.min(10, Math.max(2, halfLife)) * 10) / 10;
}

/** Duration factor y = x / (x + 2), x = years in the role. Missing dates → 1. */
export function durationFactor(years: number): number {
  if (!Number.isFinite(years) || years < 0) return 1;
  return years / (years + 2);
}

export function durationToTen(duration: number): number {
  return Math.round(clampUnit(duration) * 10);
}

/**
 * Current / future-end roles score 10/10 duration.
 * Otherwise y = years/(years+2). Missing dates → 1.
 */
export function durationFactorFromDates(
  startDate?: string | null,
  endDate?: string | null,
): number {
  if (isOngoingExperience(endDate)) return 1;
  const years = spanYears(startDate, endDate);
  if (years == null) return 1;
  return durationFactor(years);
}

export function durationScoreFromDates(
  startDate?: string | null,
  endDate?: string | null,
): { factor: number; ten: number; label: string } {
  const factor = durationFactorFromDates(startDate, endDate);
  return {
    factor,
    ten: durationToTen(factor),
    label: formatDurationUsed(startDate, endDate),
  };
}

export function mergedDurationScore(
  spans: { start?: string | null; end?: string | null }[],
): { factor: number; ten: number; label: string } {
  const ongoing = spans.some((span) => isOngoingExperience(span.end));
  if (ongoing) {
    return {
      factor: 1,
      ten: 10,
      label: formatMergedDurationUsed(spans),
    };
  }
  let years = 0;
  let any = false;
  for (const span of spans) {
    const value = spanYears(span.start, span.end);
    if (value == null) continue;
    any = true;
    years += value;
  }
  const factor = any ? durationFactor(years) : 1;
  return {
    factor,
    ten: durationToTen(factor),
    label: formatMergedDurationUsed(spans),
  };
}

/**
 * Combine 0–10 factors into an unscaled raw score.
 * Always scale the cohort afterwards so the top item is 100.
 */
export function combinedRawScore(
  relevance: number,
  impact: number,
  uniqueness: number,
  recencyTen: number,
  durationTen: number,
  mode: ScoreCombineMode = "product",
): number {
  const r = clampTen(relevance);
  const i = clampTen(impact);
  const u = clampTen(uniqueness);
  const rec = clampTen(recencyTen);
  const d = clampTen(durationTen);
  switch (mode) {
    case "average":
      return (r + i + u + rec + d) / 5;
    case "relevanceImpactTimesRest":
      return r * i * (rec + u + d);
    case "product":
    default:
      return r * i * u * rec * d;
  }
}

/** Fallback 0–100 when a global scale pass is not available. */
export function importanceFromDualScore(
  relevance: number,
  impact: number,
  uniqueness = 10,
  recencyTen = 10,
  durationTen = 10,
  mode: ScoreCombineMode = "product",
): number {
  const max = combinedRawScore(10, 10, 10, 10, 10, mode);
  if (max <= 0) return 0;
  return Math.round(
    (combinedRawScore(
      relevance,
      impact,
      uniqueness,
      recencyTen,
      durationTen,
      mode,
    ) /
      max) *
      100,
  );
}

/** @deprecated Use combinedRawScore. Kept for older call sites. */
export function rawImportance(
  relevance: number,
  impact: number,
  uniqueness: number,
  recency: number,
  duration: number,
  mode: ScoreCombineMode = "product",
): number {
  return combinedRawScore(
    relevance,
    impact,
    uniqueness,
    recencyToTen(recency),
    durationToTen(duration),
    mode,
  );
}

export function scaleRawToMax(raw: number, maxRaw: number): number {
  if (maxRaw <= 0) return 0;
  return Math.round((raw / maxRaw) * 100);
}

export interface DualScoreFields {
  relevance?: number;
  relevance_reason?: string;
  impact?: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
  /** Recency on a 0–10 scale (from the end date half-life). */
  recency?: number;
  /** Duration on a 0–10 scale from years/(years+2); current roles are 10. */
  duration?: number;
  /** Human span that produced the duration score (e.g. "8 months", "current role (2 years)"). */
  durationLabel?: string;
  reason?: string;
  score_note?: string;
}

function hasTenScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function formatDualScoreReason(input: DualScoreFields): string {
  const lines: string[] = [];
  if (hasTenScore(input.relevance)) {
    const detail = String(input.relevance_reason ?? "").trim();
    lines.push(
      `Relevance ${clampTen(input.relevance)}/10${detail ? ` — ${detail}` : ""}`,
    );
  }
  if (hasTenScore(input.impact)) {
    const detail = String(input.impact_reason ?? "").trim();
    lines.push(
      `Impact ${clampTen(input.impact)}/10${detail ? ` — ${detail}` : ""}`,
    );
  }
  if (hasTenScore(input.uniqueness)) {
    const detail = String(input.uniqueness_reason ?? "").trim();
    lines.push(
      `Uniqueness ${clampTen(input.uniqueness)}/10${detail ? ` — ${detail}` : ""}`,
    );
  }
  if (hasTenScore(input.recency)) {
    lines.push(`Recency ${clampTen(input.recency)}/10`);
  }
  if (hasTenScore(input.duration)) {
    const label = String(input.durationLabel ?? "").trim();
    lines.push(
      `Duration ${clampTen(input.duration)}/10${label ? ` — ${label}` : ""}`,
    );
  }
  const note = String(input.score_note ?? "").trim();
  if (note) lines.push(note);
  if (lines.length > 0) return lines.join("\n");
  return String(input.reason ?? "").trim();
}

export function hasDualScore(input: DualScoreFields): boolean {
  return input.relevance != null && input.impact != null;
}
