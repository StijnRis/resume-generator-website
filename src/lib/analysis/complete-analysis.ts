import {
  getAttributes,
  getExperienceById,
  getExperiences,
} from "@/lib/biography/flat";
import { applySkillListRules, applyPrecomputedAttributeMerges } from "@/lib/analysis/attribute-merges";
import { applyEducationPriority } from "@/lib/analysis/education-priority";
import { applyInterestPriority } from "@/lib/analysis/interest-priority";
import { applyAllSuggestedMerges, applyPrecomputedMerges } from "@/lib/analysis/merges";
import { expandAnalysisForPageBudget } from "@/lib/analysis/page-budget";
import { itemCategories } from "@/lib/biography/lookup";
import {
  sourceTypeLabel,
  type AttributeMergeGroup,
  type AttributeAnalysisItem,
  type Biography,
  type DynamicCategoryDefinition,
  type ExperienceAnalysisItem,
  type ExperienceMergeGroup,
  type HighLevelAnalysis,
} from "@/lib/types";

export const CODE_BACKFILL_REASON =
  "Added by code because the AI did not mention this item.";

export const CODE_CATEGORY_BACKFILL_REASON = "";

const COMPOUND_KIND_PATTERNS: { type: string; pattern: RegExp }[] = [
  { type: "research", pattern: /\bresearch\b/i },
  { type: "projects", pattern: /\bprojects?\b/i },
  { type: "education", pattern: /\beducation\b|\bdegrees?\b|\bacademic\b/i },
  { type: "work", pattern: /\bwork\b|\bemployment\b|\bprofessional experience\b/i },
  { type: "volunteer", pattern: /\bvolunteer/i },
  { type: "events", pattern: /\bevents?\b|\bhackathons?\b/i },
  { type: "sports", pattern: /\bsports?\b/i },
];

function ensureCategoriesFromAssignments(
  defined: DynamicCategoryDefinition[],
  assignedIds: string[],
): DynamicCategoryDefinition[] {
  const present = new Set(defined.map((entry) => entry.id));
  const completed = [...defined];
  let nextOrder =
    Math.max(0, ...completed.map((entry) => entry.order), 0) + 1;

  for (const id of assignedIds) {
    if (!id || present.has(id)) continue;
    present.add(id);
    completed.push({
      id,
      label: id,
      order: nextOrder++,
      reason: CODE_CATEGORY_BACKFILL_REASON,
    });
  }

  return completed;
}

function completeExperienceAnalysis(
  biography: Biography,
  experienceAnalysis: ExperienceAnalysisItem[],
): ExperienceAnalysisItem[] {
  const present = new Set(experienceAnalysis.map((item) => item.id));
  const completed = [...experienceAnalysis];
  const fallbackCategory =
    experienceAnalysis[0]?.category ||
    getExperiences(biography)[0]?.type ||
    "experience";

  for (const item of getExperiences(biography)) {
    if (!item.id || present.has(item.id)) continue;
    completed.push({
      category: fallbackCategory,
      categories: [fallbackCategory],
      id: item.id,
      relevance_score: 0,
      bullets: [],
      reason: CODE_BACKFILL_REASON,
    });
  }

  return completed;
}

function completeAttributeAnalysis(
  biography: Biography,
  attributeAnalysis: AttributeAnalysisItem[],
): AttributeAnalysisItem[] {
  const present = new Set(attributeAnalysis.map((item) => item.id));
  const completed = [...attributeAnalysis];
  const fallbackCategory =
    attributeAnalysis[0]?.category ||
    getAttributes(biography)[0]?.type ||
    "skills";

  for (const item of getAttributes(biography)) {
    if (!item.id || present.has(item.id)) continue;
    completed.push({
      category: fallbackCategory,
      categories: [fallbackCategory],
      id: item.id,
      relevance_score: 0,
      reason: CODE_BACKFILL_REASON,
    });
  }

  return completed;
}

export function completeAnalysis(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  const experience_analysis = completeExperienceAnalysis(
    biography,
    analysis.experience_analysis ?? [],
  );
  const attribute_analysis = completeAttributeAnalysis(
    biography,
    analysis.attribute_analysis ?? [],
  );

  const experience_categories = ensureCategoriesFromAssignments(
    analysis.experience_categories ?? [],
    experience_analysis.flatMap((item) => itemCategories(item)),
  );
  const attribute_categories = ensureCategoriesFromAssignments(
    analysis.attribute_categories ?? [],
    attribute_analysis.flatMap((item) => itemCategories(item)),
  );

  return applySkillListRules(biography, {
    ...analysis,
    experience_categories,
    attribute_categories,
    experience_analysis,
    attribute_analysis,
  });
}

function compoundKindsInLabel(label: string): string[] {
  return COMPOUND_KIND_PATTERNS.filter((entry) => entry.pattern.test(label)).map(
    (entry) => entry.type,
  );
}

function experienceSourceType(biography: Biography, id: string): string {
  return String(getExperienceById(biography, id)?.type ?? "").toLowerCase();
}

/** Keep one source kind per experience category (never "Research and Projects"). */
export function splitMixedExperienceCategories(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  const remap = new Map<string, string>();

  for (const item of analysis.experience_analysis) {
    const sourceType = experienceSourceType(biography, item.id);
    if (!sourceType) continue;
    const kinds = compoundKindsInLabel(item.category);
    const siblings = analysis.experience_analysis.filter(
      (entry) => entry.category === item.category,
    );
    const siblingTypes = new Set(
      siblings
        .map((entry) => experienceSourceType(biography, entry.id))
        .filter(Boolean),
    );

    const mixed = siblingTypes.size > 1;
    const compound = kinds.length >= 2;
    if (!mixed && !compound) continue;

    remap.set(item.id, sourceTypeLabel(sourceType));
  }

  if (remap.size === 0) return analysis;

  const experience_analysis = analysis.experience_analysis.map((item) => {
    const nextCategory = remap.get(item.id);
    if (!nextCategory) return item;
    const categories = [
      nextCategory,
      ...itemCategories(item).filter(
        (entry) => entry !== item.category && entry !== nextCategory,
      ),
    ];
    return { ...item, category: nextCategory, categories };
  });

  const experience_merges = (analysis.experience_merges ?? []).map((group) => {
    const firstId = group.member_ids.find((id) => remap.has(id));
    if (!firstId) return group;
    return { ...group, category: remap.get(firstId) ?? group.category };
  });

  const experience_categories = ensureCategoriesFromAssignments(
    analysis.experience_categories.filter((entry) =>
      experience_analysis.some((item) =>
        itemCategories(item).some(
          (category) => category === entry.id || category === entry.label,
        ),
      ),
    ),
    experience_analysis.flatMap((item) => itemCategories(item)),
  );

  return {
    ...analysis,
    experience_analysis,
    experience_merges,
    experience_categories,
  };
}

/** Categories, backfill, and pre-computed merges. Scoring runs in a later step. */
export function structureLlmAnalysis(
  biography: Biography,
  analysis: HighLevelAnalysis,
  experienceMerges: ExperienceMergeGroup[] = [],
  attributeMerges: AttributeMergeGroup[] = [],
): HighLevelAnalysis {
  const withMerges = applyPrecomputedAttributeMerges(
    biography,
    applyPrecomputedMerges(biography, analysis, experienceMerges),
    attributeMerges,
  );
  return applyAllSuggestedMerges(
    biography,
    splitMixedExperienceCategories(
      biography,
      completeAnalysis(biography, withMerges),
    ),
  );
}

export function maxImportanceForAttributeCategory(
  analysis: HighLevelAnalysis,
  categoryId: string,
): number {
  const mergedIds = new Set(
    (analysis.attribute_merges ?? []).flatMap((group) => group.member_ids),
  );
  let max = 0;
  for (const item of analysis.attribute_analysis) {
    if (mergedIds.has(item.id)) continue;
    if (!itemCategories(item).includes(categoryId)) continue;
    max = Math.max(max, item.relevance_score ?? 0);
  }
  for (const group of analysis.attribute_merges ?? []) {
    const cats = [group.category, ...(group.categories ?? [])].filter(
      (value): value is string => Boolean(value),
    );
    if (!cats.includes(categoryId)) continue;
    max = Math.max(max, group.relevance_score ?? 0);
  }
  return max;
}

function byImportanceDesc(
  a: { relevance_score?: number },
  b: { relevance_score?: number },
): number {
  return (b.relevance_score ?? 0) - (a.relevance_score ?? 0);
}

/**
 * Sort attribute categories and items by importance. Call after scoring or
 * when the importance formula changes — not when the user moves a slider.
 */
export function orderAttributesByImportance(
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  const defs = analysis.attribute_categories ?? [];
  const sortedDefs =
    defs.length === 0
      ? defs
      : [...defs].sort((a, b) => {
          const diff =
            maxImportanceForAttributeCategory(analysis, b.id) -
            maxImportanceForAttributeCategory(analysis, a.id);
          if (diff !== 0) return diff;
          return (a.order ?? 99) - (b.order ?? 99);
        });
  return {
    ...analysis,
    attribute_categories: sortedDefs.map((def, index) => ({
      ...def,
      order: index + 1,
    })),
    attribute_analysis: [...analysis.attribute_analysis].sort(byImportanceDesc),
    attribute_merges: [...(analysis.attribute_merges ?? [])].sort(
      byImportanceDesc,
    ),
  };
}

/** @deprecated Use orderAttributesByImportance. */
export const orderAttributeCategoriesByMaxImportance =
  orderAttributesByImportance;

/** Priority rules and page-budget fill after scores exist. */
export function finalizeScoredAnalysis(
  biography: Biography,
  analysis: HighLevelAnalysis,
  pageCount: number,
): HighLevelAnalysis {
  return expandAnalysisForPageBudget(
    biography,
    orderAttributesByImportance(
      applyInterestPriority(
        biography,
        applyEducationPriority(biography, analysis),
      ),
    ),
    pageCount,
  );
}

/** Categories, backfill, pre-computed merges, priority rules, and page-budget fill. */
export function finalizeLlmAnalysis(
  biography: Biography,
  analysis: HighLevelAnalysis,
  pageCount: number,
  experienceMerges: ExperienceMergeGroup[] = [],
  attributeMerges: AttributeMergeGroup[] = [],
): HighLevelAnalysis {
  return finalizeScoredAnalysis(
    biography,
    structureLlmAnalysis(
      biography,
      analysis,
      experienceMerges,
      attributeMerges,
    ),
    pageCount,
  );
}
