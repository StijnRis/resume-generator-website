import { getMergedAttributeDisplayName } from "@/lib/analysis/attribute-merges";
import {
  getAttributeDisplayName,
  getExperienceDisplayName,
} from "@/lib/biography/lookup";
import {
  getAttributeById,
  getAttributes,
  getExperienceById,
  getExperiences,
} from "@/lib/biography/flat";
import { mergeExperienceDataForLlm } from "@/lib/analysis/merge-experience-data";
import { languageLabel } from "@/lib/language";
import type {
  AttributeMergeGroup,
  Biography,
  ExperienceMergeGroup,
} from "@/lib/types";

/** Strip internal fields for LLM requests — flat experiences/attributes. */
export function prepareBiographyForLlm(
  biography: Biography,
): Record<string, unknown> {
  const clone = structuredClone(biography) as unknown as {
    experiences: Record<string, unknown>[];
    attributes: Record<string, unknown>[];
  };
  // Never invent skill levels — omit blank/default "Proficient" from the payload.
  // Keep type so languages/sports are categorized correctly; strip keywords.
  clone.attributes = (clone.attributes ?? []).map((attr) => {
    const next = { ...attr };
    delete next.keywords;
    const level = String(next.level ?? "").trim();
    if (!level || /^proficient$/i.test(level)) {
      delete next.level;
    }
    return next;
  });
  return clone as unknown as Record<string, unknown>;
}

function mergeLabel(
  biography: Biography,
  group: ExperienceMergeGroup,
): string {
  const names = group.member_ids
    .map((id) => getExperienceById(biography, id))
    .filter(Boolean)
    .map((item) =>
      getExperienceDisplayName(
        item as unknown as Record<string, unknown>,
        item!.type,
      ),
    );
  return names.length ? `Combined: ${names.join("; ")}` : "Combined experience";
}

function mergeAttributeDataForLlm(
  records: Record<string, unknown>[],
  displayName: string,
): Record<string, unknown> {
  if (records.length === 0) return {};
  return {
    merged: true,
    member_count: records.length,
    name: displayName,
    members: records.map((record) => ({
      name: String(record.name ?? record.title ?? record.value ?? "").trim(),
    })),
  };
}

/** Biography with similar experiences already combined into single records. */
export function prepareBiographyWithMergesForLlm(
  biography: Biography,
  experienceMerges: ExperienceMergeGroup[] = [],
  attributeMerges: AttributeMergeGroup[] = [],
): Record<string, unknown> {
  const prepared = prepareBiographyForLlm(biography);

  if (experienceMerges.length > 0) {
    const memberIds = new Set(
      experienceMerges.flatMap((group) => group.member_ids),
    );
    const remaining = (
      (prepared.experiences as Record<string, unknown>[]) ?? []
    ).filter((item) => !memberIds.has(String(item.id ?? "")));

    for (const group of experienceMerges) {
      const members = group.member_ids
        .map((id) => getExperienceById(biography, id))
        .filter(Boolean)
        .map((item) => item as unknown as Record<string, unknown>);
      if (members.length === 0) continue;
      remaining.push({
        ...mergeExperienceDataForLlm(members),
        id: group.id,
        type: members[0].type ?? group.category ?? "experience",
      });
    }
    prepared.experiences = remaining;
  }

  if (attributeMerges.length > 0) {
    const memberIds = new Set(
      attributeMerges.flatMap((group) => group.member_ids),
    );
    const remaining = (
      (prepared.attributes as Record<string, unknown>[]) ?? []
    ).filter((item) => !memberIds.has(String(item.id ?? "")));

    for (const group of attributeMerges) {
      const members = group.member_ids
        .map((id) => getAttributeById(biography, id))
        .filter(Boolean)
        .map((item) => item as unknown as Record<string, unknown>);
      if (members.length === 0) continue;
      remaining.push({
        ...mergeAttributeDataForLlm(
          members,
          getMergedAttributeDisplayName(biography, group.member_ids),
        ),
        id: group.id,
      });
    }
    prepared.attributes = remaining;
  }

  return prepared;
}

export function listRequiredExperienceIds(
  biography: Biography,
  merges: ExperienceMergeGroup[] = [],
): {
  type: string;
  id: string;
  label: string;
}[] {
  const memberIds = new Set(merges.flatMap((group) => group.member_ids));
  const singles = getExperiences(biography)
    .filter((item) => item.id && !memberIds.has(item.id))
    .map((item) => ({
      type: item.type,
      id: item.id!,
      label: getExperienceDisplayName(
        item as unknown as Record<string, unknown>,
        item.type,
      ),
    }));

  const combined = merges.map((group) => ({
    type: String(group.category ?? "experience"),
    id: group.id,
    label: mergeLabel(biography, group),
  }));

  return [...singles, ...combined];
}

export function listRequiredAttributeIds(
  biography: Biography,
  merges: AttributeMergeGroup[] = [],
): {
  id: string;
  label: string;
}[] {
  const memberIds = new Set(merges.flatMap((group) => group.member_ids));
  const singles = getAttributes(biography)
    .filter((item) => item.id && !memberIds.has(item.id))
    .map((item) => ({
      id: item.id!,
      label: getAttributeDisplayName(item, item.type),
    }));

  const combined = merges.map((group) => ({
    id: group.id,
    label: getMergedAttributeDisplayName(biography, group.member_ids),
  }));

  return [...singles, ...combined];
}

/** Full analyze user payload including explicit ID checklists. */
export function buildAnalyzeUserPayload(
  jobDescription: string,
  biography: Biography,
  experienceMerges: ExperienceMergeGroup[] = [],
  attributeMerges: AttributeMergeGroup[] = [],
  language = "eng",
): Record<string, unknown> {
  return {
    job_description: jobDescription,
    output_language: languageLabel(language),
    biography: prepareBiographyWithMergesForLlm(
      biography,
      experienceMerges,
      attributeMerges,
    ),
    required_experience_ids: listRequiredExperienceIds(
      biography,
      experienceMerges,
    ),
    required_attribute_ids: listRequiredAttributeIds(
      biography,
      attributeMerges,
    ),
  };
}

export function buildExperienceMergeUserPayload(
  jobDescription: string,
  biography: Biography,
): Record<string, unknown> {
  return {
    job_description: jobDescription,
    experiences: getExperiences(biography)
      .filter((item) => item.id)
      .map((item) => ({
        id: item.id,
        type: item.type,
        title: getExperienceDisplayName(
          item as unknown as Record<string, unknown>,
          item.type,
        ),
        organization: item.organization ?? "",
        degree: item.degree ?? "",
        start_date: item.start_date,
        end_date: item.end_date ?? "",
        summary: item.summary ?? "",
        highlights: item.highlights ?? [],
      })),
  };
}

export function buildAttributeMergeUserPayload(
  jobDescription: string,
  biography: Biography,
): Record<string, unknown> {
  return {
    job_description: jobDescription,
    attributes: getAttributes(biography)
      .filter((item) => item.id)
      .map((item) => ({
        id: item.id,
        name: getAttributeDisplayName(item, item.type),
      })),
  };
}

export function summarizeBiographyForDebug(biography: Biography): string {
  const byType = new Map<string, number>();
  for (const item of getExperiences(biography)) {
    byType.set(item.type, (byType.get(item.type) ?? 0) + 1);
  }
  const exp = [...byType.entries()]
    .map(([type, count]) => `${type}: ${count}`)
    .join(", ");

  const attrByType = new Map<string, number>();
  for (const item of getAttributes(biography)) {
    attrByType.set(item.type, (attrByType.get(item.type) ?? 0) + 1);
  }
  const attr = [...attrByType.entries()]
    .map(([type, count]) => `${type}: ${count}`)
    .join(", ");

  return `Experiences — ${exp || "none"}. Attributes — ${attr || "none"}.`;
}
