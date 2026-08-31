import {
  getExperienceBulletCount,
  getExperienceImportance,
  normalizeBullets,
} from "@/lib/analysis/experience-score";
import { formatDualScoreReason } from "@/lib/analysis/dual-score";
import { getExperiences } from "@/lib/biography/flat";
import {
  getExperienceDisplayName,
  getExperienceItemById,
} from "@/lib/biography/lookup";
import type {
  Biography,
  BiographyExperience,
  ExperienceAnalysisItem,
  ExperienceBulletCandidate,
  ExperienceMergeGroup,
  HighLevelAnalysis,
} from "@/lib/types";

export type CvExperienceUnit =
  | { type: "single"; item: ExperienceAnalysisItem }
  | { type: "merged"; group: ExperienceMergeGroup; items: ExperienceAnalysisItem[] };

function normalizeMergeKey(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

const EVENT_FAMILY_PATTERNS: { family: string; pattern: RegExp }[] = [
  { family: "hackathon", pattern: /\bhackathons?\b|\bcode\s*jam\b|\bhack\s*night\b|\bjunction\b|\bhack[\s-]?the\b/i },
  { family: "conference", pattern: /\bconferences?\b|\bsummit\b|\bmeetup\b|\bnetworking\b/i },
  { family: "competition", pattern: /\bcompetitions?\b|\bcontest\b|\bchallenge\b|\bolympiads?\b|\bctf\b/i },
  { family: "workshop", pattern: /\bworkshops?\b|\btraining\b|\bbootcamp\b/i },
  { family: "running", pattern: /\brun(ning)?\b|\bmarathon\b|\b5k\b|\b10k\b|\brace\b/i },
  { family: "mun", pattern: /\bmodel\s*united\b|\bmodel\s*un\b|\bmun\b/i },
  { family: "shadow", pattern: /\bshadow\b/i },
];

const ROLE_FAMILY_PATTERNS: { family: string; pattern: RegExp }[] = [
  { family: "intern", pattern: /\bintern(ship)?\b|\bstagiair\b/i },
  { family: "student-assistant", pattern: /\bstudent\s*assistant\b|\bteaching\s*assistant\b|\bta\b|\btutor/i },
  { family: "mentor", pattern: /\bmentor(ship)?\b|\bonboard/i },
  { family: "teacher", pattern: /\bteacher\b|\btaught\b|\bworkshop\b|\bfacilitat/i },
  { family: "software-engineer", pattern: /\bsoftware\s*engineer\b|\bdeveloper\b|\bprogrammer\b/i },
  { family: "research", pattern: /\bresearch(er)?\b|\blab\s*assistant\b/i },
];

const NON_HACKATHON_EVENT_FAMILIES = new Set([
  "running",
  "mun",
  "shadow",
  "conference",
  "workshop",
  "competition",
]);

function experienceSourceType(
  biography: Biography,
  item: ExperienceAnalysisItem,
): string {
  const source = getExperienceItemById(biography, item.category, item.id);
  return String(source?.type ?? item.category ?? "").toLowerCase();
}

function eventKindBucket(sourceType: string): string {
  const type = sourceType.toLowerCase();
  return type === "extracurriculars" ? "events" : type;
}

/**
 * Short same-kind activities (hackathons, unnamed weekend events, …) share one
 * cluster so they become a single resume line. Distinct kinds (conference,
 * workshop, race, MUN) stay in their own family.
 */
function shortActivitySimilarityKey(
  sourceType: string,
  blob: string,
): string | null {
  const bucket = eventKindBucket(sourceType);
  if (bucket !== "events") return null;
  const family = detectFamily(blob, EVENT_FAMILY_PATTERNS);
  if (family && NON_HACKATHON_EVENT_FAMILIES.has(family)) {
    return `similar|events|${family}`;
  }
  return "similar|events|repeat-kind";
}

function detectFamily(
  text: string,
  patterns: { family: string; pattern: RegExp }[],
): string | null {
  for (const entry of patterns) {
    if (entry.pattern.test(text)) return entry.family;
  }
  return null;
}

/**
 * Exact duplicate key (same title + organization).
 */
export function getExperienceMergeKey(
  biography: Biography,
  item: ExperienceAnalysisItem,
): string {
  const source = getExperienceItemById(biography, item.category, item.id);
  const title = getExperienceDisplayName(source, item.category);
  const organization = String(source?.organization ?? source?.title ?? "");
  return `exact|${normalizeMergeKey(title)}|${normalizeMergeKey(organization)}`;
}

/**
 * Broader similarity key for related roles/events that are worth combining
 * on a CV (hackathons, repeat internships at one employer, etc.).
 * Returns null when combining would not clearly help.
 */
export function getExperienceSimilarityKey(
  biography: Biography,
  item: ExperienceAnalysisItem,
): string | null {
  const source = getExperienceItemById(biography, item.category, item.id);
  if (!source) return null;

  const title = String(source.title ?? source.position ?? source.role ?? "");
  const organization = String(source.organization ?? "");
  const sourceType = experienceSourceType(biography, item);
  const blob = `${title} ${sourceType} ${organization} ${String(source.project_type ?? "")}`;

  if (sourceType === "events" || sourceType === "extracurriculars") {
    return shortActivitySimilarityKey(sourceType, blob);
  }

  if (sourceType === "education") {
    return null;
  }

  if (sourceType === "work" || sourceType === "volunteer") {
    const roleFamily = detectFamily(
      `${title} ${String(source.position ?? "")} ${String(source.role ?? "")}`,
      ROLE_FAMILY_PATTERNS,
    );
    if (organization && roleFamily) {
      return `similar|${sourceType}|${normalizeMergeKey(organization)}|${roleFamily}`;
    }
    if (roleFamily) {
      return `similar|${sourceType}|role|${roleFamily}`;
    }
    if (organization) {
      return `similar|${sourceType}|org|${normalizeMergeKey(organization)}`;
    }
    return null;
  }

  if (sourceType === "research") {
    const family = detectFamily(blob, ROLE_FAMILY_PATTERNS);
    if (organization && family) {
      return `similar|research|${normalizeMergeKey(organization)}|${family}`;
    }
    return null;
  }

  if (sourceType === "projects") {
    const family = detectFamily(blob, EVENT_FAMILY_PATTERNS);
    if (family) return `similar|projects|${family}`;
    return null;
  }

  return null;
}

function shouldSuggestMerge(
  biography: Biography,
  analysis: HighLevelAnalysis,
  memberIds: string[],
): boolean {
  if (memberIds.length < 2) return false;

  const members = memberIds
    .map((id) => analysis.experience_analysis.find((item) => item.id === id))
    .filter((item): item is ExperienceAnalysisItem => item != null);

  if (members.length < 2) return false;

  // Combining many short/low-bullet items always helps space.
  const avgBullets =
    members.reduce((sum, item) => sum + getExperienceBulletCount(item), 0) /
    members.length;
  if (avgBullets <= 3) return true;

  const sourceTypes = members.map((item) =>
    experienceSourceType(biography, item),
  );
  if (
    sourceTypes.every(
      (type) =>
        type === "events" ||
        type === "extracurriculars" ||
        type === "research",
    )
  ) {
    return true;
  }

  // Same employer repeats are usually better as one line on a CV.
  const orgs = members.map((item) => {
    const source = getExperienceItemById(biography, item.category, item.id);
    return normalizeMergeKey(String(source?.organization ?? ""));
  });
  if (orgs[0] && orgs.every((org) => org === orgs[0])) return true;

  return members.length >= 2;
}

export function suggestMergeGroupsForCategory(
  biography: Biography,
  analysis: HighLevelAnalysis,
  category?: string,
): string[][] {
  const mergedIds = getMemberIdsInMerges(analysis);
  const items = analysis.experience_analysis.filter(
    (item) =>
      !mergedIds.has(item.id) &&
      (category == null || item.category === category),
  );

  const byKey = new Map<string, string[]>();

  const add = (key: string, id: string) => {
    const list = byKey.get(key) ?? [];
    if (!list.includes(id)) list.push(id);
    byKey.set(key, list);
  };

  for (const item of items) {
    add(getExperienceMergeKey(biography, item), item.id);
    const similar = getExperienceSimilarityKey(biography, item);
    if (similar) add(similar, item.id);
  }

  const seen = new Set<string>();
  const suggestions: string[][] = [];

  for (const memberIds of byKey.values()) {
    if (memberIds.length < 2) continue;
    if (!shouldSuggestMerge(biography, analysis, memberIds)) continue;

    const signature = [...memberIds].sort().join("|");
    if (seen.has(signature)) continue;
    seen.add(signature);
    suggestions.push(memberIds);
  }

  suggestions.sort((a, b) => b.length - a.length);
  const used = new Set<string>();
  const disjoint: string[][] = [];
  for (const memberIds of suggestions) {
    const free = memberIds.filter((id) => !used.has(id));
    if (free.length < 2) continue;
    if (!shouldSuggestMerge(biography, analysis, free)) continue;
    disjoint.push(free);
    for (const id of free) used.add(id);
  }

  return disjoint;
}

export function getMergeMap(
  analysis: HighLevelAnalysis,
): Map<string, ExperienceMergeGroup> {
  const map = new Map<string, ExperienceMergeGroup>();
  for (const group of analysis.experience_merges ?? []) {
    for (const memberId of group.member_ids) {
      map.set(memberId, group);
    }
  }
  return map;
}

export function getMemberIdsInMerges(analysis: HighLevelAnalysis): Set<string> {
  const ids = new Set<string>();
  for (const group of analysis.experience_merges ?? []) {
    for (const memberId of group.member_ids) {
      ids.add(memberId);
    }
  }
  return ids;
}

export function getMergeGroupCategory(
  analysis: HighLevelAnalysis,
  group: ExperienceMergeGroup,
): string | null {
  if (group.category) return group.category;
  const first = analysis.experience_analysis.find(
    (item) => item.id === group.member_ids[0],
  );
  return first?.category ?? null;
}

export function getMergeGroupsForCategory(
  analysis: HighLevelAnalysis,
  category: string,
): ExperienceMergeGroup[] {
  return (analysis.experience_merges ?? []).filter(
    (group) => getMergeGroupCategory(analysis, group) === category,
  );
}

export function buildExperienceUnits(
  analysis: HighLevelAnalysis,
): CvExperienceUnit[] {
  const mergeMap = getMergeMap(analysis);
  const renderedGroups = new Set<string>();
  const units: CvExperienceUnit[] = [];

  for (const item of analysis.experience_analysis) {
    const group = mergeMap.get(item.id);
    if (group) {
      if (renderedGroups.has(group.id)) continue;
      renderedGroups.add(group.id);

      const items = group.member_ids
        .map((memberId) =>
          analysis.experience_analysis.find((entry) => entry.id === memberId),
        )
        .filter((entry): entry is ExperienceAnalysisItem => entry != null);

      if (items.length > 0) {
        units.push({ type: "merged", group, items });
      }
      continue;
    }

    units.push({ type: "single", item });
  }

  return units;
}

export function getUnitImportance(unit: CvExperienceUnit): number {
  if (unit.type === "single") {
    return getExperienceImportance(unit.item);
  }
  if (unit.group.relevance_score != null) {
    return getExperienceImportance({
      relevance_score: unit.group.relevance_score,
    });
  }
  return Math.max(...unit.items.map(getExperienceImportance));
}

export function getUnitBulletCount(unit: CvExperienceUnit): number {
  if (unit.type === "single") {
    return getExperienceBulletCount(unit.item);
  }
  if (unit.group.bullets != null) {
    return getExperienceBulletCount({ bullets: unit.group.bullets });
  }
  return Math.max(0, ...unit.items.map(getExperienceBulletCount));
}

/** Bullet candidates for a unit (merged groups prefer their own bullet list). */
export function getUnitBullets(
  unit: CvExperienceUnit,
): ExperienceBulletCandidate[] {
  if (unit.type === "single") {
    return normalizeBullets(unit.item.bullets, unit.item.id);
  }
  if (unit.group.bullets != null) {
    return normalizeBullets(unit.group.bullets, unit.group.id);
  }
  return unit.items.flatMap((item) =>
    normalizeBullets(item.bullets, item.id),
  );
}

export function isUnitIncluded(unit: CvExperienceUnit): boolean {
  return getUnitImportance(unit) > 0;
}

export function getUnitCvId(unit: CvExperienceUnit): string {
  return unit.type === "single" ? unit.item.id : unit.group.id;
}

export const MANUAL_MERGE_REASON = "Combined manually in the editor.";
export const MERGED_MEMBER_REASON = "Member of a combined entry.";

export function mergeIdForMembers(memberIds: string[]): string {
  return `merge:${[...memberIds].filter(Boolean).sort().join("+")}`;
}

const DEGREE_LEVEL_PATTERNS: { level: string; pattern: RegExp }[] = [
  { level: "bachelor", pattern: /\b(bsc|b\.sc|ba\b|b\.a\.|bachelor|undergraduate|undergrad)\b/i },
  { level: "master", pattern: /\b(msc|m\.sc|ms\b|ma\b|m\.a\.|meng|m\.eng|master)\b/i },
  { level: "phd", pattern: /\b(phd|ph\.d|dphil|doctorate|doctoral)\b/i },
  { level: "associate", pattern: /\b(associate degree|associate's)\b/i },
  { level: "secondary", pattern: /\b(high school|secondary|vwo|havo|atheneum|gymnasium)\b/i },
];

export function educationDegreeLevel(
  item: BiographyExperience | Record<string, unknown>,
): string | null {
  const blob = [
    item.title,
    (item as BiographyExperience).degree,
    (item as BiographyExperience).area,
    item.position,
    item.role,
  ]
    .filter(Boolean)
    .join(" ");
  for (const entry of DEGREE_LEVEL_PATTERNS) {
    if (entry.pattern.test(blob)) return entry.level;
  }
  return null;
}

function compatibleExperienceTypes(a: string, b: string): boolean {
  const norm = (type: string) =>
    type.toLowerCase() === "extracurriculars" ? "events" : type.toLowerCase();
  return norm(a) === norm(b);
}

export function isSafeExperienceMerge(
  biography: Biography,
  memberIds: string[],
): boolean {
  const unique = [...new Set(memberIds.filter(Boolean))];
  if (unique.length < 2) return false;

  const items = unique
    .map((id) => getExperiences(biography).find((item) => item.id === id))
    .filter((item): item is BiographyExperience => item != null);
  if (items.length !== unique.length) return false;

  const types = items.map((item) => String(item.type ?? ""));
  if (types.some((type, index) => !compatibleExperienceTypes(type, types[0]))) {
    return false;
  }

  const levels = new Set(
    items.map((item) => educationDegreeLevel(item)).filter(Boolean),
  );
  if (levels.size > 1) return false;

  if (types.every((type) => type.toLowerCase() === "education")) {
    const firstKey = biographyMergeKey(items[0]);
    if (!items.every((item) => biographyMergeKey(item) === firstKey)) {
      return false;
    }
    const degrees = items
      .map((item) => normalizeMergeKey(String(item.degree ?? "")))
      .filter(Boolean);
    if (new Set(degrees).size > 1) return false;
    const startYears = items
      .map((item) => String(item.start_date ?? "").slice(0, 4))
      .filter((year) => /^\d{4}$/.test(year));
    if (new Set(startYears).size > 1) return false;
  }

  return true;
}

export function sanitizeProposedExperienceMerges(
  biography: Biography,
  proposed: { member_ids?: string[]; reason?: string }[] | undefined,
): ExperienceMergeGroup[] {
  const used = new Set<string>();
  const groups: ExperienceMergeGroup[] = [];

  for (const entry of proposed ?? []) {
    const memberIds = [...new Set((entry.member_ids ?? []).filter(Boolean))];
    if (memberIds.some((id) => used.has(id))) continue;
    if (!isSafeExperienceMerge(biography, memberIds)) continue;
    const first = getExperiences(biography).find(
      (item) => item.id === memberIds[0],
    );
    groups.push({
      id: mergeIdForMembers(memberIds),
      category: first?.type || "experience",
      member_ids: memberIds,
      reason: String(entry.reason ?? "").trim() || mergeReasonFromKey(""),
    });
    for (const id of memberIds) used.add(id);
  }

  return groups;
}

/**
 * LLM merges plus same-kind clusters from the biography (hackathons, etc.).
 * Extends an LLM group with leftover members from the matching code cluster
 * when that is still a safe merge.
 */
export function finalizeProposedExperienceMerges(
  biography: Biography,
  proposed: { member_ids?: string[]; reason?: string }[] | undefined,
): ExperienceMergeGroup[] {
  const fromLlm = sanitizeProposedExperienceMerges(biography, proposed);
  const used = new Set(fromLlm.flatMap((group) => group.member_ids));
  const fromCode = proposeBiographyMerges(biography);

  const extended = fromLlm.map((group) => {
    const match = fromCode.find((code) =>
      code.member_ids.some((id) => group.member_ids.includes(id)),
    );
    if (!match) return group;
    const extra = match.member_ids.filter((id) => !used.has(id));
    if (extra.length === 0) return group;
    const combined = [...group.member_ids, ...extra];
    if (!isSafeExperienceMerge(biography, combined)) return group;
    for (const id of extra) used.add(id);
    return {
      ...group,
      id: mergeIdForMembers(combined),
      member_ids: combined,
    };
  });

  const leftovers = fromCode
    .map((group) => ({
      ...group,
      member_ids: group.member_ids.filter((id) => !used.has(id)),
    }))
    .filter((group) => group.member_ids.length >= 2)
    .map((group) => ({
      ...group,
      id: mergeIdForMembers(group.member_ids),
    }));

  return [...extended, ...leftovers];
}

export function mergeReasonFromKey(key: string): string {
  if (key.startsWith("exact|")) return "Same title and organization.";
  if (key.includes("hackathon") || key.includes("competition") || key.includes("repeat-kind")) {
    return "Similar short events of the same kind.";
  }
  if (key.includes("|sports|")) return "Related sports activities.";
  if (
    key.includes("|conference|") ||
    key.includes("|workshop|") ||
    key.includes("|running|") ||
    key.includes("|mun|") ||
    key.includes("|shadow|")
  ) {
    return "Similar events of the same type.";
  }
  if (key.includes("|org|")) {
    return "Repeat roles at the same organization.";
  }
  if (key.includes("|role|")) {
    return "Similar roles combined into one resume entry.";
  }
  if (key.includes("|research|")) return "Related research work.";
  if (key.includes("|projects|")) {
    return "Similar projects combined into one resume entry.";
  }
  return "Similar experiences combined into one resume entry.";
}

function biographyMergeKey(item: BiographyExperience): string {
  const title = getExperienceDisplayName(
    item as unknown as Record<string, unknown>,
    item.type,
  );
  const organization = String(item.organization ?? item.title ?? "");
  return `exact|${normalizeMergeKey(title)}|${normalizeMergeKey(organization)}`;
}

function biographySimilarityKey(item: BiographyExperience): string | null {
  const title = String(item.title ?? item.position ?? item.role ?? "");
  const organization = String(item.organization ?? "");
  const sourceType = String(item.type ?? "").toLowerCase();
  const blob = `${title} ${sourceType} ${organization} ${String(item.project_type ?? "")}`;

  if (sourceType === "events" || sourceType === "extracurriculars") {
    return shortActivitySimilarityKey(sourceType, blob);
  }

  if (sourceType === "education") return null;

  if (sourceType === "work" || sourceType === "volunteer") {
    const roleFamily = detectFamily(
      `${title} ${String(item.position ?? "")} ${String(item.role ?? "")}`,
      ROLE_FAMILY_PATTERNS,
    );
    if (organization && roleFamily) {
      return `similar|${sourceType}|${normalizeMergeKey(organization)}|${roleFamily}`;
    }
    if (roleFamily) return `similar|${sourceType}|role|${roleFamily}`;
    if (organization) {
      return `similar|${sourceType}|org|${normalizeMergeKey(organization)}`;
    }
    return null;
  }

  if (sourceType === "research") {
    const family = detectFamily(blob, ROLE_FAMILY_PATTERNS);
    if (organization && family) {
      return `similar|research|${normalizeMergeKey(organization)}|${family}`;
    }
    return null;
  }

  if (sourceType === "projects") {
    const family = detectFamily(blob, EVENT_FAMILY_PATTERNS);
    if (family) return `similar|projects|${family}`;
    return null;
  }

  return null;
}

function disjointMemberGroups(groups: string[][]): string[][] {
  const sorted = [...groups].sort((a, b) => b.length - a.length);
  const used = new Set<string>();
  const disjoint: string[][] = [];
  for (const memberIds of sorted) {
    const free = memberIds.filter((id) => !used.has(id));
    if (free.length < 2) continue;
    disjoint.push(free);
    for (const id of free) used.add(id);
  }
  return disjoint;
}

/** Combine similar biography experiences before AI analysis. */
export function proposeBiographyMerges(
  biography: Biography,
): ExperienceMergeGroup[] {
  const items = getExperiences(biography).filter((item) => item.id);
  const byKey = new Map<string, string[]>();

  const add = (key: string, id: string) => {
    const list = byKey.get(key) ?? [];
    if (!list.includes(id)) list.push(id);
    byKey.set(key, list);
  };

  for (const item of items) {
    add(biographyMergeKey(item), item.id!);
    const similar = biographySimilarityKey(item);
    if (similar) add(similar, item.id!);
  }

  const groups: { memberIds: string[]; reason: string }[] = [];
  for (const [key, memberIds] of byKey.entries()) {
    if (memberIds.length < 2) continue;
    groups.push({ memberIds, reason: mergeReasonFromKey(key) });
  }

  return disjointMemberGroups(groups.map((group) => group.memberIds))
    .filter((memberIds) => isSafeExperienceMerge(biography, memberIds))
    .map((memberIds) => {
      const match = groups.find((group) =>
        memberIds.every((id) => group.memberIds.includes(id)),
      );
      const first = items.find((item) => item.id === memberIds[0]);
      return {
        id: mergeIdForMembers(memberIds),
        category: first?.type || "experience",
        member_ids: memberIds,
        reason: match?.reason ?? mergeReasonFromKey(""),
      };
    });
}

/**
 * Map analyze results for pre-merged ids onto merge groups, and keep
 * member rows (without their own bullets) for the editor.
 */
export function applyPrecomputedMerges(
  biography: Biography,
  analysis: HighLevelAnalysis,
  merges: ExperienceMergeGroup[],
): HighLevelAnalysis {
  if (merges.length === 0) {
    return { ...analysis, experience_merges: analysis.experience_merges ?? [] };
  }

  const knownIds = new Set(
    getExperiences(biography)
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id)),
  );
  const mergeIds = new Set(merges.map((group) => group.id));
  const byId = new Map(
    analysis.experience_analysis.map((item) => [item.id, item]),
  );

  const nextMerges = merges.map((group) => {
    const scored = byId.get(group.id);
    return {
      ...group,
      category: scored?.category ?? group.category,
      categories: scored?.categories ?? group.categories,
      relevance_score: scored?.relevance_score ?? group.relevance_score,
      relevance: scored?.relevance ?? group.relevance,
      relevance_reason: scored?.relevance_reason ?? group.relevance_reason,
      impact: scored?.impact ?? group.impact,
      impact_reason: scored?.impact_reason ?? group.impact_reason,
      bullets: scored?.bullets ?? group.bullets,
      score_reason:
        formatDualScoreReason(scored ?? group) ||
        scored?.reason ||
        group.score_reason,
      reason: group.reason || mergeReasonFromKey(""),
    };
  });

  let experience_analysis = analysis.experience_analysis.filter(
    (item) => knownIds.has(item.id) && !mergeIds.has(item.id),
  );

  for (const group of nextMerges) {
    for (const memberId of group.member_ids) {
      const existing = experience_analysis.find((item) => item.id === memberId);
      const nextItem: ExperienceAnalysisItem = {
        id: memberId,
        category: group.category ?? existing?.category ?? "experience",
        categories: group.categories ??
          existing?.categories ?? [
            group.category ?? existing?.category ?? "experience",
          ],
        relevance_score:
          group.relevance_score ?? existing?.relevance_score ?? 0,
        reason: MERGED_MEMBER_REASON,
        bullets: [],
      };
      if (existing) {
        experience_analysis = experience_analysis.map((item) =>
          item.id === memberId ? nextItem : item,
        );
      } else {
        experience_analysis.push(nextItem);
      }
    }
  }

  return {
    ...analysis,
    experience_analysis,
    experience_merges: nextMerges,
  };
}

export function createMergeGroup(
  category: string,
  memberIds: string[],
  reason = MANUAL_MERGE_REASON,
): ExperienceMergeGroup {
  return {
    id: mergeIdForMembers(memberIds),
    category,
    member_ids: memberIds,
    reason,
  };
}

export function removeMemberFromMerges(
  analysis: HighLevelAnalysis,
  memberId: string,
): HighLevelAnalysis {
  const merges = (analysis.experience_merges ?? [])
    .map((group) => ({
      ...group,
      member_ids: group.member_ids.filter((id) => id !== memberId),
    }))
    .filter((group) => group.member_ids.length >= 2);

  return { ...analysis, experience_merges: merges };
}

export function addMergeGroup(
  analysis: HighLevelAnalysis,
  category: string,
  memberIds: string[],
): HighLevelAnalysis {
  if (memberIds.length < 2) return analysis;

  const members = memberIds
    .map((id) => analysis.experience_analysis.find((item) => item.id === id))
    .filter((item): item is ExperienceAnalysisItem => item != null);

  if (members.length < 2) return analysis;

  let next = analysis;
  for (const memberId of memberIds) {
    next = removeMemberFromMerges(next, memberId);
  }

  const group: ExperienceMergeGroup = {
    ...createMergeGroup(category, memberIds, MANUAL_MERGE_REASON),
    relevance_score: Math.max(...members.map(getExperienceImportance)),
    bullets: members.flatMap((item) => normalizeBullets(item.bullets)),
  };

  return {
    ...next,
    experience_merges: [...(next.experience_merges ?? []), group],
  };
}

export function removeMergeGroup(
  analysis: HighLevelAnalysis,
  groupId: string,
): HighLevelAnalysis {
  return {
    ...analysis,
    experience_merges: (analysis.experience_merges ?? []).filter(
      (group) => group.id !== groupId,
    ),
  };
}

export function updateMergeGroup(
  analysis: HighLevelAnalysis,
  groupId: string,
  update: Partial<
    Pick<
      ExperienceMergeGroup,
      "relevance_score" | "bullets" | "reason" | "score_reason"
    >
  >,
): HighLevelAnalysis {
  return {
    ...analysis,
    experience_merges: (analysis.experience_merges ?? []).map((group) =>
      group.id === groupId ? { ...group, ...update } : group,
    ),
  };
}

/** Auto-apply all code-detected merge suggestions, including across AI sections. */
export function applyAllSuggestedMerges(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  let next = analysis;
  for (const memberIds of suggestMergeGroupsForCategory(biography, next)) {
    const first = next.experience_analysis.find(
      (item) => item.id === memberIds[0],
    );
    if (!first) continue;
    next = addMergeGroup(next, first.category, memberIds);
  }
  return next;
}

export function getSuggestedMergeLabel(
  biography: Biography,
  analysis: HighLevelAnalysis,
  memberIds: string[],
): string {
  const first = analysis.experience_analysis.find(
    (item) => item.id === memberIds[0],
  );
  if (!first) return `Combine ${memberIds.length} entries`;

  const source = getExperienceItemById(biography, first.category, first.id);
  const name = getExperienceDisplayName(source, first.category);
  return `${memberIds.length}× ${name}`;
}
