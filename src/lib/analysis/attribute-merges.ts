import { formatDualScoreReason } from "@/lib/analysis/dual-score";
import { MANUAL_MERGE_REASON } from "@/lib/analysis/merges";
import {
  getAttributeCategoryDefs,
  getAttributeDisplayName,
  getAttributeItemById,
  getCategoryLabel,
} from "@/lib/biography/lookup";
import { getAttributes } from "@/lib/biography/flat";
import type {
  AttributeAnalysisItem,
  AttributeMergeGroup,
  Biography,
  BiographyAttribute,
  HighLevelAnalysis,
} from "@/lib/types";

export type CvAttributeUnit =
  | { type: "single"; item: AttributeAnalysisItem }
  | {
      type: "merged";
      group: AttributeMergeGroup;
      items: AttributeAnalysisItem[];
    };

export function getAttributeMergeGroups(
  analysis: HighLevelAnalysis,
): AttributeMergeGroup[] {
  return analysis.attribute_merges ?? [];
}

export function getMemberIdsInAttributeMerges(
  analysis: HighLevelAnalysis,
): Set<string> {
  const ids = new Set<string>();
  for (const group of getAttributeMergeGroups(analysis)) {
    for (const id of group.member_ids) ids.add(id);
  }
  return ids;
}

export function getAttributeMergeGroupsForCategory(
  analysis: HighLevelAnalysis,
  category: string,
): AttributeMergeGroup[] {
  return getAttributeMergeGroups(analysis).filter((group) => {
    if (group.category) return group.category === category;
    const members = group.member_ids
      .map((id) => analysis.attribute_analysis.find((item) => item.id === id))
      .filter((item): item is AttributeAnalysisItem => item != null);
    return members.length > 0 && members.every((item) => item.category === category);
  });
}

export function buildAttributeUnits(
  analysis: HighLevelAnalysis,
): CvAttributeUnit[] {
  const mergedIds = getMemberIdsInAttributeMerges(analysis);
  const units: CvAttributeUnit[] = [];

  for (const group of getAttributeMergeGroups(analysis)) {
    const items = group.member_ids
      .map((id) => analysis.attribute_analysis.find((item) => item.id === id))
      .filter((item): item is AttributeAnalysisItem => item != null);
    if (items.length === 0) continue;
    units.push({ type: "merged", group, items });
  }

  for (const item of analysis.attribute_analysis) {
    if (mergedIds.has(item.id)) continue;
    if (item.relevance_score <= 0) continue;
    units.push({ type: "single", item });
  }

  return units;
}

export function getAttributeUnitId(unit: CvAttributeUnit): string {
  return unit.type === "merged" ? unit.group.id : unit.item.id;
}

export function getAttributeUnitCategory(unit: CvAttributeUnit): string {
  if (unit.type === "merged") {
    return unit.group.category ?? unit.items[0]?.category ?? "";
  }
  return unit.item.category;
}

export function getAttributeUnitImportance(unit: CvAttributeUnit): number {
  if (unit.type === "merged") {
    if (unit.group.relevance_score != null) return unit.group.relevance_score;
    return Math.max(0, ...unit.items.map((item) => item.relevance_score));
  }
  return unit.item.relevance_score;
}

export const MERGED_ATTRIBUTE_MEMBER_REASON = "Member of a combined attribute.";

export function attributeMergeIdForMembers(memberIds: string[]): string {
  return `attr-merge:${[...memberIds].filter(Boolean).sort().join("+")}`;
}

function compatibleAttributeTypes(a: string, b: string): boolean {
  const norm = (type: string) =>
    type.toLowerCase() === "tools" ? "skills" : type.toLowerCase();
  return norm(a) === norm(b);
}

function normalizeAttributeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[._/\-]+/g, " ")
    .replace(/\b(js|ts)\b/g, (match) =>
      match === "js" ? "javascript" : "typescript",
    )
    .replace(/\breact\.?js\b/g, "react")
    .replace(/\bnode\.?js\b/g, "node")
    .replace(/\bamazon web services\b/g, "aws")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeAttributeName(value: string): string[] {
  return normalizeAttributeName(value)
    .split(" ")
    .filter((token) => token.length > 0);
}

/** True when one name's words are all present in the other (e.g. Mentorship ⊂ Technical Mentorship). */
function namesNearDuplicate(a: string, b: string): boolean {
  const left = tokenizeAttributeName(a);
  const right = tokenizeAttributeName(b);
  if (left.length === 0 || right.length === 0) return false;
  if (left.join(" ") === right.join(" ")) return true;
  const [shorter, longer] =
    left.length <= right.length ? [left, right] : [right, left];
  if (shorter.every((token) => token.length < 2)) return false;
  const longerSet = new Set(longer);
  return shorter.every((token) => longerSet.has(token));
}

export function isSafeAttributeMerge(
  biography: Biography,
  memberIds: string[],
): boolean {
  const unique = [...new Set(memberIds.filter(Boolean))];
  if (unique.length < 2) return false;
  const items = unique
    .map((id) => getAttributes(biography).find((item) => item.id === id))
    .filter((item): item is BiographyAttribute => item != null);
  if (items.length !== unique.length) return false;
  const types = items.map((item) => String(item.type ?? ""));
  return types.every((type) => compatibleAttributeTypes(type, types[0]));
}

export const SUBSET_TITLE_MERGE_REASON =
  "One title is a subset of the other.";

function attributeNameForId(biography: Biography, id: string): string {
  const item = getAttributes(biography).find((entry) => entry.id === id);
  return item ? getAttributeDisplayName(item, item.type) : "";
}

/** Shortest / most general title among merged members (e.g. Mentorship ⊂ Technical Mentorship). */
export function getMergedAttributeDisplayName(
  biography: Biography,
  memberIds: string[],
): string {
  const names = memberIds
    .map((id) => attributeNameForId(biography, id))
    .filter(Boolean);
  if (names.length === 0) return "Combined attribute";
  return [...names].sort((a, b) => {
    const tokensA = tokenizeAttributeName(a);
    const tokensB = tokenizeAttributeName(b);
    if (tokensA.length !== tokensB.length) {
      return tokensA.length - tokensB.length;
    }
    if (a.length !== b.length) return a.length - b.length;
    return a.localeCompare(b);
  })[0];
}

function makeAttributeMergeGroup(
  biography: Biography,
  memberIds: string[],
  reason: string,
): AttributeMergeGroup {
  return {
    id: attributeMergeIdForMembers(memberIds),
    member_ids: memberIds,
    title: getMergedAttributeDisplayName(biography, memberIds),
    reason,
  };
}

export function sanitizeProposedAttributeMerges(
  biography: Biography,
  proposed: { member_ids?: string[]; reason?: string }[] | undefined,
): AttributeMergeGroup[] {
  const used = new Set<string>();
  const groups: AttributeMergeGroup[] = [];
  for (const entry of proposed ?? []) {
    const memberIds = [...new Set((entry.member_ids ?? []).filter(Boolean))];
    if (memberIds.some((id) => used.has(id))) continue;
    if (!isSafeAttributeMerge(biography, memberIds)) continue;
    groups.push(
      makeAttributeMergeGroup(
        biography,
        memberIds,
        String(entry.reason ?? "").trim() || "Similar attributes combined.",
      ),
    );
    for (const id of memberIds) used.add(id);
  }
  return groups;
}

/**
 * Merge attributes when one title's words are all present in another
 * (Mentorship ⊂ Technical Mentorship). Skips ids already in `existing`.
 */
export function proposeSubsetTitleAttributeMerges(
  biography: Biography,
  existing: AttributeMergeGroup[] = [],
): AttributeMergeGroup[] {
  const used = new Set(existing.flatMap((group) => group.member_ids));
  const candidates = getAttributes(biography).filter(
    (item) => item.id && !used.has(item.id),
  );
  if (candidates.length < 2) return [];

  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const next = parent.get(id) ?? id;
    if (next !== id) {
      const root = find(next);
      parent.set(id, root);
      return root;
    }
    return id;
  };
  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootA, rootB);
  };

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      if (!a.id || !b.id) continue;
      if (!isSafeAttributeMerge(biography, [a.id, b.id])) continue;
      const nameA = getAttributeDisplayName(a, a.type);
      const nameB = getAttributeDisplayName(b, b.type);
      if (!namesNearDuplicate(nameA, nameB)) continue;
      union(a.id, b.id);
    }
  }

  const clusters = new Map<string, string[]>();
  for (const item of candidates) {
    if (!item.id) continue;
    const root = find(item.id);
    const list = clusters.get(root) ?? [];
    list.push(item.id);
    clusters.set(root, list);
  }

  const groups: AttributeMergeGroup[] = [];
  for (const memberIds of clusters.values()) {
    if (memberIds.length < 2) continue;
    if (!isSafeAttributeMerge(biography, memberIds)) continue;
    groups.push(
      makeAttributeMergeGroup(
        biography,
        memberIds,
        SUBSET_TITLE_MERGE_REASON,
      ),
    );
  }
  return groups;
}

/** AI merge proposals plus code subset-title merges. IDs are assigned here. */
export function finalizeProposedAttributeMerges(
  biography: Biography,
  proposed: { member_ids?: string[]; reason?: string }[] | undefined,
): AttributeMergeGroup[] {
  const ai = sanitizeProposedAttributeMerges(biography, proposed);
  return [...ai, ...proposeSubsetTitleAttributeMerges(biography, ai)];
}

export function applyPrecomputedAttributeMerges(
  biography: Biography,
  analysis: HighLevelAnalysis,
  merges: AttributeMergeGroup[],
): HighLevelAnalysis {
  if (merges.length === 0) {
    return { ...analysis, attribute_merges: analysis.attribute_merges ?? [] };
  }

  const knownIds = new Set(
    getAttributes(biography)
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id)),
  );
  const mergeIds = new Set(merges.map((group) => group.id));
  const byId = new Map(
    analysis.attribute_analysis.map((item) => [item.id, item]),
  );

  const nextMerges = merges.map((group) => {
    const scored = byId.get(group.id);
    const memberItems = group.member_ids
      .map((id) => byId.get(id))
      .filter((item): item is AttributeAnalysisItem => item != null);
    const memberCategory = memberItems.find((item) => item.category)?.category;
    const definedCategory =
      analysis.attribute_categories.find((entry) => entry.label)?.label ||
      analysis.attribute_categories[0]?.id;
    return {
      ...group,
      category: scored?.category ?? group.category ?? memberCategory ?? definedCategory,
      relevance_score:
        scored?.relevance_score ??
        (memberItems.length
          ? Math.max(...memberItems.map((item) => item.relevance_score))
          : group.relevance_score),
      relevance: scored?.relevance ?? group.relevance,
      relevance_reason: scored?.relevance_reason ?? group.relevance_reason,
      impact: scored?.impact ?? group.impact,
      impact_reason: scored?.impact_reason ?? group.impact_reason,
      score_reason:
        formatDualScoreReason(scored ?? group) ||
        scored?.reason ||
        group.score_reason,
      reason: group.reason,
      title:
        group.title?.trim() ||
        getMergedAttributeDisplayName(biography, group.member_ids),
    };
  });

  let attribute_analysis = analysis.attribute_analysis.filter(
    (item) => knownIds.has(item.id) && !mergeIds.has(item.id),
  );

  for (const group of nextMerges) {
    for (const memberId of group.member_ids) {
      const existing = attribute_analysis.find((item) => item.id === memberId);
      const nextItem: AttributeAnalysisItem = {
        id: memberId,
        category: group.category ?? existing?.category ?? "Technical Skills",
        categories:
          group.categories ??
          existing?.categories ?? [
            group.category ?? existing?.category ?? "Technical Skills",
          ],
        relevance_score:
          group.relevance_score ?? existing?.relevance_score ?? 0,
        reason: MERGED_ATTRIBUTE_MEMBER_REASON,
      };
      if (existing) {
        attribute_analysis = attribute_analysis.map((item) =>
          item.id === memberId ? nextItem : item,
        );
      } else {
        attribute_analysis.push(nextItem);
      }
    }
  }

  return {
    ...analysis,
    attribute_analysis,
    attribute_merges: nextMerges,
  };
}

/**
 * Include an attribute category when it has at least one item with score > 0.
 * Page-fit decides how many rows actually appear, and never leaves a lone row
 * when a second category exists.
 */
export function shouldIncludeAttributeCategory(
  analysis: HighLevelAnalysis,
  category: string,
): boolean {
  return analysis.attribute_analysis.some(
    (item) => item.category === category && item.relevance_score > 0,
  );
}

export function addAttributeMergeGroup(
  analysis: HighLevelAnalysis,
  memberIds: string[],
  category?: AttributeAnalysisItem["category"],
): HighLevelAnalysis {
  const unique = [...new Set(memberIds)].filter(Boolean);
  if (unique.length < 2) return analysis;

  const members = unique
    .map((id) => analysis.attribute_analysis.find((item) => item.id === id))
    .filter((item): item is AttributeAnalysisItem => item != null);
  if (members.length < 2) return analysis;

  let next = analysis;
  for (const memberId of unique) {
    next = removeMemberFromAttributeMerges(next, memberId);
  }

  const group: AttributeMergeGroup = {
    id: attributeMergeIdForMembers(unique),
    category: category ?? members[0].category,
    member_ids: unique,
    relevance_score: Math.max(...members.map((item) => item.relevance_score)),
    reason: MANUAL_MERGE_REASON,
  };

  return {
    ...next,
    attribute_merges: [...(next.attribute_merges ?? []), group],
  };
}

export function removeMemberFromAttributeMerges(
  analysis: HighLevelAnalysis,
  memberId: string,
): HighLevelAnalysis {
  const merges = (analysis.attribute_merges ?? [])
    .map((group) => ({
      ...group,
      member_ids: group.member_ids.filter((id) => id !== memberId),
    }))
    .filter((group) => group.member_ids.length >= 2);

  return { ...analysis, attribute_merges: merges };
}

export function removeAttributeMergeGroup(
  analysis: HighLevelAnalysis,
  groupId: string,
): HighLevelAnalysis {
  return {
    ...analysis,
    attribute_merges: (analysis.attribute_merges ?? []).filter(
      (group) => group.id !== groupId,
    ),
  };
}

export function updateAttributeMergeGroup(
  analysis: HighLevelAnalysis,
  groupId: string,
  update: Partial<
    Pick<AttributeMergeGroup, "relevance_score" | "title" | "score_reason">
  >,
): HighLevelAnalysis {
  const merges = (analysis.attribute_merges ?? []).map((group) =>
    group.id === groupId ? { ...group, ...update } : group,
  );
  const group = merges.find((entry) => entry.id === groupId);
  if (!group || update.relevance_score == null) {
    return { ...analysis, attribute_merges: merges };
  }
  const memberIds = new Set(group.member_ids);
  return {
    ...analysis,
    attribute_merges: merges,
    attribute_analysis: analysis.attribute_analysis.map((item) =>
      memberIds.has(item.id)
        ? { ...item, relevance_score: update.relevance_score as number }
        : item,
    ),
  };
}

export function getAttributeMergeLabel(
  biography: Biography,
  analysis: HighLevelAnalysis,
  memberIds: string[],
): string {
  const names = memberIds
    .map((id) => {
      const item = analysis.attribute_analysis.find((entry) => entry.id === id);
      if (!item) return null;
      const source = getAttributeItemById(biography, item.category, item.id);
      return getAttributeDisplayName(source, item.category);
    })
    .filter(Boolean);
  if (names.length === 0) return "Combined attributes";
  if (names.length <= 3) return names.join(" · ");
  return `${names.slice(0, 2).join(" · ")} +${names.length - 2}`;
}

export function defaultAttributeSectionTitle(
  analysis: HighLevelAnalysis,
  unit: CvAttributeUnit,
): string {
  if (unit.type === "merged") {
    if (unit.group.title?.trim()) return unit.group.title.trim();
    const cat = unit.group.category ?? unit.items[0]?.category;
    return cat ? getCategoryLabel(analysis, cat) : "Attributes";
  }
  return getCategoryLabel(analysis, unit.item.category);
}

const ATTRIBUTE_FAMILY_PATTERNS: { family: string; pattern: RegExp }[] = [
  { family: "cloud", pattern: /\b(aws|azure|gcp|cloud)\b/i },
  {
    family: "frontend",
    pattern: /\b(react|vue|angular|svelte|next|frontend|css|html|tailwind)\b/i,
  },
  {
    family: "backend",
    pattern: /\b(node|django|flask|spring|express|backend|fastapi)\b/i,
  },
  {
    family: "data",
    pattern: /\b(sql|postgres|mysql|mongo|spark|pandas|numpy|etl|data)\b/i,
  },
  {
    family: "devops",
    pattern: /\b(docker|kubernetes|k8s|terraform|ci|cd|devops|jenkins)\b/i,
  },
  {
    family: "languages",
    pattern:
      /\b(python|java|typescript|javascript|c\+\+|golang|go|rust|kotlin|swift)\b/i,
  },
];

function attributeSimilarityKey(
  biography: Biography,
  item: AttributeAnalysisItem,
): string | null {
  if (item.category !== "skills" && item.category !== "tools") {
    const source = getAttributeItemById(biography, item.category, item.id);
    const type =
      source && typeof source === "object"
        ? String((source as { type?: string }).type ?? "")
        : "";
    if (type !== "skills" && type !== "tools") return null;
  }
  if (item.relevance_score <= 0) return null;

  const source = getAttributeItemById(biography, item.category, item.id);
  const name = normalizeAttributeName(
    getAttributeDisplayName(source, item.category),
  );
  if (!name || name.length < 2) return null;

  for (const entry of ATTRIBUTE_FAMILY_PATTERNS) {
    if (entry.pattern.test(name)) {
      return `family|${item.category}|${entry.family}`;
    }
  }

  // Aggressive near-duplicate key: first token (≥3 chars) within category.
  const token = name.split(" ").find((part) => part.length >= 3);
  if (token) return `token|${item.category}|${token}`;

  return `exact|${item.category}|${name}`;
}

const STANDALONE_SOFT_SKILLS = new Set([
  "communication",
  "communications",
  "teamwork",
  "team work",
  "team player",
  "leadership",
  "problem solving",
  "adaptability",
  "time management",
  "creativity",
  "collaboration",
  "interpersonal",
  "interpersonal skills",
  "critical thinking",
  "attention to detail",
  "work ethic",
  "organization",
  "organizational skills",
  "organisational skills",
  "flexibility",
  "motivation",
  "self motivation",
  "empathy",
  "conflict resolution",
  "presentation skills",
  "listening",
  "active listening",
  "negotiation",
  "positive attitude",
  "multitasking",
  "reliability",
  "punctuality",
  "patience",
  "integrity",
  "professionalism",
]);

function isSkillOrToolAttribute(
  biography: Biography,
  item: AttributeAnalysisItem,
): boolean {
  const source = getAttributeItemById(biography, item.category, item.id);
  const type =
    source && typeof source === "object"
      ? String((source as { type?: string }).type ?? item.category)
      : item.category;
  return type === "skills" || type === "tools";
}

function isSoftSkillsCategory(label: string): boolean {
  return /\bsoft\b/i.test(label);
}

function isTechnicalSkillsCategory(label: string): boolean {
  if (isSoftSkillsCategory(label)) return false;
  return (
    /\btechnical\b|\btools?\b|\bhard\b/i.test(label) || /^skills$/i.test(label)
  );
}

const SOFT_SKILLS_LABEL = "Soft Skills";

function relocateStandaloneSoftSkills(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  const toMove = analysis.attribute_analysis.filter((item) => {
    if (!isSkillOrToolAttribute(biography, item)) return false;
    if (item.relevance_score <= 0) return false;
    if (isSoftSkillsCategory(item.category)) return false;
    if (!isTechnicalSkillsCategory(item.category) && item.category !== "skills") {
      return false;
    }
    const name = normalizeAttributeName(
      getAttributeDisplayName(
        getAttributeItemById(biography, item.category, item.id),
        item.category,
      ),
    );
    return STANDALONE_SOFT_SKILLS.has(name);
  });
  if (toMove.length === 0) return analysis;

  const existingSoft = analysis.attribute_categories.find((entry) =>
    isSoftSkillsCategory(entry.label || entry.id),
  );
  const softLabel = existingSoft?.label || SOFT_SKILLS_LABEL;
  const attribute_categories = existingSoft
    ? analysis.attribute_categories
    : [
        ...analysis.attribute_categories,
        {
          id: softLabel,
          label: softLabel,
          order:
            Math.max(
              0,
              ...analysis.attribute_categories.map((entry) => entry.order),
            ) + 1,
          reason: "Interpersonal skills kept separate from technical skills.",
        },
      ];

  const moveIds = new Set(toMove.map((item) => item.id));
  return {
    ...analysis,
    attribute_categories,
    attribute_analysis: analysis.attribute_analysis.map((item) =>
      moveIds.has(item.id)
        ? {
            ...item,
            category: softLabel,
            categories: [
              softLabel,
              ...(item.categories ?? []).filter((entry) => entry !== softLabel),
            ],
            reason: item.reason.includes("Soft Skills")
              ? item.reason
              : `${item.reason} (Moved to Soft Skills.)`.trim(),
          }
        : item,
    ),
  };
}

/**
 * Merge skills/tools whose names share the same words (token subset).
 * Keep them as a combined attribute inside the category (do not drop).
 */
function collapseContainedAttributeDuplicates(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  const mergedIds = getMemberIdsInAttributeMerges(analysis);
  const candidates = analysis.attribute_analysis.filter(
    (item) =>
      item.relevance_score > 0 &&
      !mergedIds.has(item.id) &&
      isSkillOrToolAttribute(biography, item),
  );
  if (candidates.length < 2) return analysis;

  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const next = parent.get(id) ?? id;
    if (next !== id) {
      const root = find(next);
      parent.set(id, root);
      return root;
    }
    return id;
  };
  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootA, rootB);
  };

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      const nameA = getAttributeDisplayName(
        getAttributeItemById(biography, a.category, a.id),
        a.category,
      );
      const nameB = getAttributeDisplayName(
        getAttributeItemById(biography, b.category, b.id),
        b.category,
      );
      if (!namesNearDuplicate(nameA, nameB)) continue;
      if (!isSafeAttributeMerge(biography, [a.id, b.id])) continue;
      union(a.id, b.id);
    }
  }

  const groups = new Map<string, AttributeAnalysisItem[]>();
  for (const item of candidates) {
    const root = find(item.id);
    const list = groups.get(root) ?? [];
    list.push(item);
    groups.set(root, list);
  }

  let next = analysis;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const ids = members.map((item) => item.id);
    next = addAttributeMergeGroup(next, ids, members[0].category);
    const group = (next.attribute_merges ?? []).find(
      (entry) =>
        entry.member_ids.length === ids.length &&
        ids.every((id) => entry.member_ids.includes(id)),
    );
    if (group) {
      next = {
        ...next,
        attribute_merges: (next.attribute_merges ?? []).map((entry) =>
          entry.id === group.id
            ? {
                ...entry,
                title: getMergedAttributeDisplayName(biography, ids),
                reason: entry.reason || SUBSET_TITLE_MERGE_REASON,
              }
            : entry,
        ),
      };
    }
  }

  return next;
}

/** Drop standalone soft skills and collapse word-contained skill duplicates. */
export function applySkillListRules(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  return collapseContainedAttributeDuplicates(
    biography,
    relocateStandaloneSoftSkills(biography, analysis),
  );
}

/**
 * Suggest aggressive attribute merges: near-duplicates and family clusters
 * within skills/tools (groups of 2+).
 */
export function suggestAttributeMergeGroups(
  biography: Biography,
  analysis: HighLevelAnalysis,
): string[][] {
  const merged = getMemberIdsInAttributeMerges(analysis);
  const candidates = analysis.attribute_analysis.filter(
    (item) =>
      !merged.has(item.id) &&
      item.relevance_score > 0 &&
      isSkillOrToolAttribute(biography, item),
  );

  const buckets = new Map<string, AttributeAnalysisItem[]>();
  for (const item of candidates) {
    const key = attributeSimilarityKey(biography, item);
    if (!key) continue;
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }

  const suggestions: string[][] = [];
  const used = new Set<string>();

  // Near-duplicate pairs across the category (even different family keys).
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      if (a.category !== b.category) continue;
      if (used.has(a.id) || used.has(b.id)) continue;
      const nameA = getAttributeDisplayName(
        getAttributeItemById(biography, a.category, a.id),
        a.category,
      );
      const nameB = getAttributeDisplayName(
        getAttributeItemById(biography, b.category, b.id),
        b.category,
      );
      if (!namesNearDuplicate(nameA, nameB)) continue;
      suggestions.push([a.id, b.id]);
      used.add(a.id);
      used.add(b.id);
    }
  }

  for (const members of buckets.values()) {
    const ids = members
      .map((item) => item.id)
      .filter((id) => !used.has(id));
    if (ids.length < 2) continue;
    suggestions.push(ids);
    for (const id of ids) used.add(id);
  }

  return suggestions;
}

export function applyAllSuggestedAttributeMerges(
  biography: Biography,
  analysis: HighLevelAnalysis,
): HighLevelAnalysis {
  let next = analysis;
  for (const memberIds of suggestAttributeMergeGroups(biography, next)) {
    const first = next.attribute_analysis.find(
      (item) => item.id === memberIds[0],
    );
    next = addAttributeMergeGroup(next, memberIds, first?.category);
  }
  return next;
}

export function getSuggestedAttributeMergeLabel(
  biography: Biography,
  analysis: HighLevelAnalysis,
  memberIds: string[],
): string {
  return getAttributeMergeLabel(biography, analysis, memberIds);
}

/** Categories present in attribute analysis (for UI suggestion loops). */
export function attributeCategoriesWithItems(
  analysis: HighLevelAnalysis,
): string[] {
  const present = new Set(
    analysis.attribute_analysis.map((item) => item.category),
  );
  return getAttributeCategoryDefs(analysis)
    .map((def) => def.id)
    .filter((id) => present.has(id));
}
