import { getMergedAttributeDisplayName } from "@/lib/analysis/attribute-merges";
import { assignBulletIds } from "@/lib/analysis/experience-score";
import {
  buildExperienceUnits,
  getUnitBullets,
  getUnitCvId,
} from "@/lib/analysis/merges";
import { getAttributeById } from "@/lib/biography/flat";
import { getAttributeDisplayName } from "@/lib/biography/lookup";
import type {
  Biography,
  ExperienceBulletCandidate,
  GenerateAnalysisResponse,
  GeneratedCvTexts,
  HighLevelAnalysis,
} from "@/lib/types";

const PLACEHOLDER_IMPORTANCE = 50;

export function mapGenerateResponseToAnalysis(
  data: GenerateAnalysisResponse,
): HighLevelAnalysis {
  return {
    experience_categories: [],
    attribute_categories: [],
    summary_importance: 70,
    experience_analysis: data.experience_analysis.map((item) => {
      const category = item.category?.trim() || "";
      return {
        id: item.id,
        category,
        categories: category ? [category] : [],
        relevance_score: PLACEHOLDER_IMPORTANCE,
        reason: "",
        bullets: assignBulletIds(
          (item.bullets ?? []).map((bullet) => ({
            id: "",
            text: bullet.text,
            importance: PLACEHOLDER_IMPORTANCE,
          })),
          item.id,
        ),
      };
    }),
    attribute_analysis: data.attribute_analysis.map((item) => {
      const category = item.category?.trim() || "";
      return {
        id: item.id,
        category,
        categories: category ? [category] : [],
        relevance_score: PLACEHOLDER_IMPORTANCE,
        reason: "",
      };
    }),
  };
}

export function textsFromGenerateResponse(
  data: GenerateAnalysisResponse,
  analysis: HighLevelAnalysis,
): GeneratedCvTexts {
  const generatedById = new Map(
    data.experience_analysis.map((item) => [item.id, item]),
  );
  const experiences: GeneratedCvTexts["experiences"] = {};

  for (const unit of buildExperienceUnits(analysis)) {
    const id = getUnitCvId(unit);
    const generated =
      generatedById.get(id) ??
      (unit.type === "merged"
        ? unit.items
            .map((item) => generatedById.get(item.id))
            .find((entry) => entry != null)
        : undefined);
    const bullets = getUnitBullets(unit);
    experiences[id] = {
      title: generated?.title?.trim() || undefined,
      organization: generated?.organization?.trim() || undefined,
      location: generated?.location?.trim() || undefined,
      bullets: Object.fromEntries(
        bullets.map((bullet, index) => [
          bullet.id,
          (bullet.text || generated?.bullets[index]?.text || "").trim(),
        ]),
      ),
    };
  }

  return {
    summary: data.summary,
    experiences,
  };
}

export function syncGeneratedTextsOntoAnalysis(
  analysis: HighLevelAnalysis,
  texts: GeneratedCvTexts,
): HighLevelAnalysis {
  const apply = (
    id: string,
    bullets: ExperienceBulletCandidate[] | undefined,
  ): ExperienceBulletCandidate[] => {
    const generated = texts.experiences[id]?.bullets ?? {};
    const ids = Object.keys(generated);
    const list = bullets ?? [];
    if (ids.length === 0) return list;
    const byId = new Map(list.map((bullet) => [bullet.id, bullet]));
    return ids.map((bulletId, index) => {
      const existing = byId.get(bulletId);
      return {
        id: existing?.id ?? bulletId ?? `${id}-b${index + 1}`,
        text: generated[bulletId],
        importance: existing?.importance ?? PLACEHOLDER_IMPORTANCE,
        relevance: existing?.relevance,
        relevance_reason: existing?.relevance_reason,
        impact: existing?.impact,
        impact_reason: existing?.impact_reason,
      };
    });
  };

  return {
    ...analysis,
    experience_analysis: analysis.experience_analysis.map((item) => ({
      ...item,
      bullets: apply(item.id, item.bullets),
    })),
    experience_merges: (analysis.experience_merges ?? []).map((group) => ({
      ...group,
      bullets: apply(group.id, group.bullets),
    })),
  };
}

export function buildScoreUserPayload(
  jobDescription: string,
  analysis: HighLevelAnalysis,
  texts: GeneratedCvTexts,
  biography?: Biography,
): Record<string, unknown> {
  const units = buildExperienceUnits(analysis);
  const experiences = units.map((unit) => {
    const id = getUnitCvId(unit);
    const generated = texts.experiences[id];
    return {
      id,
      title: generated?.title ?? "",
      bullets: getUnitBullets(unit).map(
        (bullet) => generated?.bullets?.[bullet.id] ?? bullet.text ?? "",
      ),
    };
  });

  const mergedAttributeIds = new Set(
    (analysis.attribute_merges ?? []).flatMap((group) => group.member_ids),
  );
  const attributes = [
    ...analysis.attribute_analysis
      .filter((item) => item.id && !mergedAttributeIds.has(item.id))
      .map((item) => {
        const source = biography ? getAttributeById(biography, item.id) : null;
        const name = source
          ? getAttributeDisplayName(source, source.type)
          : "";
        return {
          id: item.id,
          type: source?.type ?? item.category ?? "",
          category: item.category,
          name: name.trim() || item.id,
        };
      }),
    ...(analysis.attribute_merges ?? []).map((group) => ({
      id: group.id,
      type: "merged",
      category: group.category ?? "",
      name:
        (group.title ??
          (biography
            ? getMergedAttributeDisplayName(biography, group.member_ids)
            : group.id)
        ).trim() || group.id,
    })),
  ];

  return {
    job_description: jobDescription,
    experiences,
    attributes,
  };
}

export function filterScoreUserPayload(
  payload: Record<string, unknown>,
  experienceIds: string[],
  attributeIds: string[],
): Record<string, unknown> {
  const experienceSet = new Set(experienceIds);
  const attributeSet = new Set(attributeIds);
  const experiences = Array.isArray(payload.experiences)
    ? payload.experiences.filter(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          experienceSet.has(String((entry as { id?: string }).id ?? "")),
      )
    : [];
  const attributes = Array.isArray(payload.attributes)
    ? payload.attributes.filter(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          attributeSet.has(String((entry as { id?: string }).id ?? "")),
      )
    : [];
  return {
    ...payload,
    experiences,
    attributes,
  };
}
