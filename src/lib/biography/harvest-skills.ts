import type {
  Biography,
  BiographyAttribute,
  BiographyExperience,
} from "@/lib/types";
import { getExperiences } from "@/lib/biography/flat";

const GENERIC_SKILL_BUCKET =
  /^(technologies|skills|technical skills|tools|programming languages|competencies|expertise|tech stack)$/i;

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function uniqueNames(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = normalizeName(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function sportsExperienceToAttribute(
  item: BiographyExperience,
): BiographyAttribute {
  return {
    type: "sports",
    id: item.id,
    name: item.title || item.organization || "Sport",
    title: item.title,
    summary: item.summary,
    highlights: item.highlights,
  };
}

/** Sports belong on the attributes list, not as resume experience entries. */
export function relocateSportsToAttributes(biography: Biography): Biography {
  const sports = biography.experiences.filter((item) => item.type === "sports");
  if (sports.length === 0) return biography;
  return {
    ...biography,
    experiences: biography.experiences.filter((item) => item.type !== "sports"),
    attributes: [
      ...biography.attributes,
      ...sports.map(sportsExperienceToAttribute),
    ],
  };
}

function collectStrings(field: unknown): string[] {
  if (!Array.isArray(field)) return [];
  return field.map((value) => String(value ?? "").trim()).filter(Boolean);
}

function indexByName(
  attributes: BiographyAttribute[],
  type: string,
): Map<string, BiographyAttribute> {
  const map = new Map<string, BiographyAttribute>();
  for (const attr of attributes) {
    if (attr.type !== type) continue;
    const name = String(attr.name ?? attr.title ?? attr.value ?? "").trim();
    if (!name) continue;
    const key = normalizeName(name);
    if (!map.has(key)) map.set(key, attr);
  }
  return map;
}

/** JSON Resume skill rows often store real skills in `keywords`. */
function namesFromSkillAttribute(attr: BiographyAttribute): string[] {
  const keywords = collectStrings(attr.keywords);
  const name = String(attr.name ?? attr.title ?? attr.value ?? "").trim();
  if (keywords.length > 0) {
    if (name && !GENERIC_SKILL_BUCKET.test(name)) {
      return uniqueNames([name, ...keywords]);
    }
    return uniqueNames(keywords);
  }
  if (name && !GENERIC_SKILL_BUCKET.test(name)) return [name];
  return [];
}

function reuseOrCreate(
  name: string,
  type: "skills" | "tools",
  existing: Map<string, BiographyAttribute>,
): BiographyAttribute {
  const prev = existing.get(normalizeName(name));
  if (prev) {
    const { keywords: _keywords, ...rest } = prev;
    return { ...rest, type, name };
  }
  return { type, name };
}

function otherAttributeKey(attr: BiographyAttribute): string {
  const name = String(
    attr.name ?? attr.title ?? attr.value ?? attr.language ?? "",
  ).trim();
  return `${attr.type}:${normalizeName(name)}`;
}

/**
 * Collect every attribute for the AI pipeline: existing biography attributes
 * plus skills/tools listed on experiences. Exact-name duplicates are dropped.
 * Near-duplicates (Mentorship ⊂ Technical Mentorship) are left for merge.
 */
export function collectBiographyAttributes(biography: Biography): Biography {
  biography = relocateSportsToAttributes(biography);
  const existingSkills = indexByName(biography.attributes, "skills");
  const existingTools = indexByName(biography.attributes, "tools");

  const otherAttributes: BiographyAttribute[] = [];
  const seenOther = new Set<string>();
  for (const attr of biography.attributes) {
    if (attr.type === "skills" || attr.type === "tools") continue;
    const key = otherAttributeKey(attr);
    if (!key.endsWith(":") && seenOther.has(key)) continue;
    if (!key.endsWith(":")) seenOther.add(key);
    const { keywords: _keywords, ...rest } = attr;
    otherAttributes.push(rest);
  }

  const skillNames = uniqueNames([
    ...biography.attributes
      .filter((attr) => attr.type === "skills")
      .flatMap(namesFromSkillAttribute),
    ...getExperiences(biography).flatMap((item) => collectStrings(item.skills)),
  ]);

  const skillKeys = new Set(skillNames.map(normalizeName));
  const toolNames = uniqueNames([
    ...biography.attributes
      .filter((attr) => attr.type === "tools")
      .flatMap(namesFromSkillAttribute),
    ...getExperiences(biography).flatMap((item) => collectStrings(item.tools)),
  ]).filter((name) => !skillKeys.has(normalizeName(name)));

  return {
    ...biography,
    attributes: [
      ...otherAttributes,
      ...skillNames.map((name) => reuseOrCreate(name, "skills", existingSkills)),
      ...toolNames.map((name) => reuseOrCreate(name, "tools", existingTools)),
    ],
  };
}

/** @deprecated Use collectBiographyAttributes */
export const ensureSkillsFromDocument = collectBiographyAttributes;
