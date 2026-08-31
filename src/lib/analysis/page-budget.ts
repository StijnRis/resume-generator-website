import {
  buildExperienceUnits,
  getUnitImportance,
  isUnitIncluded,
  updateMergeGroup,
  type CvExperienceUnit,
} from "@/lib/analysis/merges";
import type {
  Biography,
  ExperienceBulletCandidate,
  HighLevelAnalysis,
} from "@/lib/types";

/** Bumps importance on 0-importance bullets (in order) until `minCount` bullets are eligible. */
function bumpBulletList(
  bullets: ExperienceBulletCandidate[] | undefined,
  minCount: number,
): ExperienceBulletCandidate[] {
  const list = bullets ?? [];
  let remaining =
    minCount - list.filter((bullet) => (bullet.importance ?? 0) > 0).length;
  if (remaining <= 0) return list;

  return list.map((bullet) => {
    if (remaining <= 0 || bullet.importance > 0) return bullet;
    remaining -= 1;
    return { ...bullet, importance: 40 };
  });
}

function promoteReason(reason: string): string {
  if (reason.includes("Added by code") || reason.includes("Promoted to fill")) {
    return "Promoted to fill the target page budget.";
  }
  return `${reason} (Promoted to fill page budget.)`;
}

/** Rough minimum included experiences to aim for ~N pages of content. */
function targetIncludedUnits(pageCount: number): number {
  return Math.max(6, pageCount * 6);
}

function applyUnitBulletBump(
  analysis: HighLevelAnalysis,
  unit: CvExperienceUnit,
  minCount: number,
  extra?: { relevance_score?: number; reason?: string },
): HighLevelAnalysis {
  if (unit.type === "merged") {
    return updateMergeGroup(analysis, unit.group.id, {
      relevance_score: extra?.relevance_score ?? unit.group.relevance_score,
      bullets: bumpBulletList(unit.group.bullets, minCount),
    });
  }

  return {
    ...analysis,
    experience_analysis: analysis.experience_analysis.map((entry) =>
      entry.id === unit.item.id
        ? {
            ...entry,
            relevance_score: extra?.relevance_score ?? entry.relevance_score,
            reason: extra?.reason ?? entry.reason,
            bullets: bumpBulletList(entry.bullets, minCount),
          }
        : entry,
    ),
  };
}

/**
 * Promote excluded experiences when the analysis would under-fill the page budget.
 */
export function expandAnalysisForPageBudget(
  biography: Biography,
  analysis: HighLevelAnalysis,
  pageCount: number,
): HighLevelAnalysis {
  void biography;
  let next = analysis;
  const target = targetIncludedUnits(pageCount);

  const countIncluded = () =>
    buildExperienceUnits(next).filter(isUnitIncluded).length;

  if (countIncluded() < target) {
    const excluded = buildExperienceUnits(next)
      .filter((unit) => !isUnitIncluded(unit))
      .sort((a, b) => getUnitImportance(b) - getUnitImportance(a));

    for (const unit of excluded) {
      if (countIncluded() >= target) break;
      const reason =
        unit.type === "single" ? promoteReason(unit.item.reason) : undefined;
      next = applyUnitBulletBump(next, unit, 1, {
        relevance_score: 25,
        reason,
      });
    }
  }

  return next;
}
