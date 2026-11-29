export type ExperienceSourceType = string;
export type AttributeSourceType = string;

/** Known source keys that may appear on uploaded biography JSON. */
export const KNOWN_EXPERIENCE_SOURCE_TYPES = [
  "work",
  "education",
  "volunteer",
  "extracurriculars",
  "events",
  "competitions",
  "networking",
  "research",
  "projects",
  "experience",
] as const;

export const KNOWN_ATTRIBUTE_SOURCE_TYPES = [
  "skills",
  "tools",
  "interests",
  "certificates",
  "awards",
  "publications",
  "references",
  "languages",
  "sports",
] as const;

/** @deprecated Prefer dynamic AI category ids (string). Kept for label fallbacks. */
export type ExperienceCategoryKey =
  | "work"
  | "education"
  | "volunteer"
  | "extracurriculars"
  | "events"
  | "research"
  | "projects";

/** @deprecated Prefer dynamic AI category ids (string). */
export type AttributeCategoryKey =
  | "skills"
  | "tools"
  | "interests"
  | "certificates"
  | "awards"
  | "publications"
  | "references"
  | "languages"
  | "sports";

export type BiographyCategoryKey = string;

export interface Location {
  city: string;
  region: string;
  country: string;
  country_code: string;
}

export interface Profile {
  network: string;
  username: string;
  url: string;
}

export interface Basics {
  name: string;
  email: string;
  image: string;
  phone: string;
  location: Location;
  profiles: Profile[];
  /**
   * Ordered contact strings for the CV header line.
   * When set (even empty), replaces the default email/phone/LinkedIn/GitHub/location composition.
   */
  header_contacts?: string[];
}

export type ContactKind = "email" | "phone" | "linkedin" | "other";

/** One editable contact line shown under the name on the resume. */
export interface ContactDetail {
  id: string;
  value: string;
  kind?: ContactKind;
}

/** Flat experience item; `type` is the original JSON key / source bucket. */
export interface BiographyExperience {
  id?: string;
  type: ExperienceSourceType;
  title: string;
  hours_per_week?: number | null;
  start_date: string;
  end_date?: string | null;
  location: string;
  url?: string | null;
  /** All link variants; master resume schema entries carry `urls` arrays. */
  urls?: string[];
  /** Background facts about the entry, not accomplishments. */
  context?: string[];
  /** Referee / supervisor contacts carried over from the master resume schema. */
  contacts?: unknown[];
  summary?: string | null;
  highlights?: string[];
  skills?: string[];
  tools?: string[];
  organization?: string;
  position?: string;
  role?: string;
  degree?: string;
  area?: string;
  grade?: number | null;
  grade_scale?: number | null;
  courses?: unknown[];
  roles?: string[];
  /** Original project `type` field when the source was projects. */
  project_type?: string | null;
  goal?: string;
  reference?: string;
}

/** Flat attribute item; `type` is the original JSON key / source bucket. */
export interface BiographyAttribute {
  id?: string;
  type: AttributeSourceType;
  name?: string;
  title?: string;
  value?: string;
  level?: string;
  keywords?: string[];
  language?: string;
  fluency?: string;
  date?: string;
  issuer?: string;
  awarder?: string;
  publisher?: string;
  release_date?: string;
  reference?: string;
  position?: string;
  contact?: string;
  url?: string | null;
  summary?: string | null;
  highlights?: string[];
}

export interface Biography {
  basics: Basics;
  label: string;
  summary: string;
  experiences: BiographyExperience[];
  attributes: BiographyAttribute[];
}

/** AI-defined CV section category (dynamic). */
export interface DynamicCategoryDefinition {
  /** Same as label; used as the category key on analysis items. */
  id: string;
  /** Resume heading; analysis items refer to this exact string. */
  label: string;
  /** Section order: 1 = first. */
  order: number;
  reason: string;
}

/** One resume bullet (text + show-importance). */
export interface ExperienceBulletCandidate {
  id: string;
  /** @deprecated Topics are no longer generated; kept for older sessions. */
  topic?: string;
  /** 0 = never show; 100 = always prefer. Used by page-fit. */
  importance: number;
  /** Job-fit 0–10 (AI). */
  relevance?: number;
  relevance_reason?: string;
  /** Outcome/scale 0–10 (AI). */
  impact?: number;
  impact_reason?: string;
  /** Distinctiveness 0–10 (AI): 0 = baseline expectation, 10 = top ~10% of applicants. */
  uniqueness?: number;
  uniqueness_reason?: string;
  /** Recency 0–10 from the parent experience end date. */
  recency?: number;
  /** Duration 0–10 from years/(years+2) of the parent experience. */
  duration?: number;
  /** Generated or user-edited bullet text. */
  text?: string;
}

export interface ExperienceAnalysisItem {
  /** Primary resume section (first of `categories`). */
  category: string;
  /** Best-fit section first, then alternatives. Always at least one. */
  categories?: string[];
  id: string;
  /** 0–100 page-fit importance from the selected score-combine formula, scaled so the top item is 100. */
  relevance_score: number;
  /** Job-fit 0–10 (AI). */
  relevance?: number;
  relevance_reason?: string;
  /** Outcome/scale 0–10 (AI). */
  impact?: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
  /** Recency 0–10 from the end date (1.0 half-life → 5/10 at 8 years). */
  recency?: number;
  /** Duration 0–10 from years/(years+2). Current/future-end roles are 10/10. */
  duration?: number;
  reason: string;
  score_note?: string;
  bullets: ExperienceBulletCandidate[];
}

export interface AttributeAnalysisItem {
  /** Primary resume section (first of `categories`). */
  category: string;
  /** Best-fit section first, then alternatives. Always at least one. */
  categories?: string[];
  id: string;
  relevance_score: number;
  relevance?: number;
  relevance_reason?: string;
  impact?: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
  recency?: number;
  duration?: number;
  reason: string;
  score_note?: string;
}

export interface ExperienceMergeGroup {
  id: string;
  category?: string;
  categories?: string[];
  member_ids: string[];
  relevance_score?: number;
  relevance?: number;
  relevance_reason?: string;
  impact?: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
  recency?: number;
  duration?: number;
  bullets?: ExperienceBulletCandidate[];
  /** Why these items were combined (code heuristic, AI, or manual). */
  reason?: string;
  /** Why this combined entry has its importance score. */
  score_reason?: string;
  score_note?: string;
}

export interface AttributeMergeGroup {
  id: string;
  category?: string;
  categories?: string[];
  member_ids: string[];
  relevance_score?: number;
  relevance?: number;
  relevance_reason?: string;
  impact?: number;
  impact_reason?: string;
  uniqueness?: number;
  uniqueness_reason?: string;
  recency?: number;
  duration?: number;
  score_note?: string;
  /** Display name for the combined item inside its attribute category. */
  title?: string;
  /** Why these items were combined (AI, code, or manual). */
  reason?: string;
  /** Why this combined item has its importance score. */
  score_reason?: string;
}

export interface ProposedMergeGroup {
  member_ids: string[];
  reason: string;
}

export interface MergeProposalResponse {
  merges: ProposedMergeGroup[];
}

export interface HighLevelAnalysis {
  experience_categories: DynamicCategoryDefinition[];
  attribute_categories: DynamicCategoryDefinition[];
  experience_analysis: ExperienceAnalysisItem[];
  attribute_analysis: AttributeAnalysisItem[];
  /** 0 = omit summary; 1–100 = keep priority vs other content. */
  summary_importance?: number;
  experience_merges?: ExperienceMergeGroup[];
  attribute_merges?: AttributeMergeGroup[];
}

export interface GeneratedExperienceItem {
  id: string;
  category: string;
  title: string;
  organization?: string;
  location?: string;
  bullets: { text: string }[];
}

export interface GenerateAnalysisResponse {
  experience_analysis: GeneratedExperienceItem[];
  attribute_analysis: { id: string; category: string }[];
  summary: string;
}

export interface ScoreBullet {
  relevance: number;
  impact: number;
  uniqueness: number;
  /** Not requested from the model (saves output tokens); kept optional. */
  relevance_reason?: string;
  impact_reason?: string;
  uniqueness_reason?: string;
}

export interface ScoreExperience {
  id: string;
  relevance: number;
  relevance_reason: string;
  impact: number;
  impact_reason: string;
  uniqueness: number;
  uniqueness_reason: string;
  bullets: ScoreBullet[];
}

export interface ScoreAttribute {
  id: string;
  relevance: number;
  impact: number;
  uniqueness: number;
  /** Not requested from the model (saves output tokens); kept optional. */
  relevance_reason?: string;
  impact_reason?: string;
  uniqueness_reason?: string;
}

export interface ScoreResponse {
  experiences: ScoreExperience[];
  attributes: ScoreAttribute[];
}

export interface BatchedExperienceText {
  id: string;
  bullets: { text: string }[];
  title?: string;
  organization?: string;
  location?: string;
}

export interface BatchedCvTextGeneration {
  summary: string;
  experiences: BatchedExperienceText[];
}

export interface GeneratedCvExperienceText {
  title?: string;
  organization?: string;
  location?: string;
  /** Editable date range shown on the CV (overrides biography dates when set). */
  dateRange?: string;
  /** Bullet text keyed by bullet id. */
  bullets?: Record<string, string>;
}

export interface GeneratedCvAttributeText {
  title: string;
  /** Translated/copied item labels keyed by attribute item id. */
  items?: Record<string, string>;
}

export interface TranslationMapping {
  original: string;
  translated: string;
}

export interface GeneratedCvTexts {
  summary?: string;
  experiences: Record<string, GeneratedCvExperienceText>;
  attributes?: Record<string, GeneratedCvAttributeText>;
  translations?: TranslationMapping[];
  language?: string;
  uiLabels?: {
    at?: string;
    attributesHeading?: string;
    present?: string;
    starting?: string;
    expected?: string;
    sectionTitles?: Record<string, string>;
  };
}

export type BiographyKeyMapping = Record<string, string>;

export type ScoreCombineMode =
  | "product"
  | "average"
  | "relevanceImpactTimesRest";

export interface GenerationSettings {
  jobDescription: string;
  anonymousMode: boolean;
  pageCount: number;
  contacts: ContactDetail[];
  language: string;
  /** How 0–10 factors become 0–100 importance. Reapplied without calling the model. */
  scoreCombine: ScoreCombineMode;
  /** Recency half-life in years (editable; seeded from the uploaded CV). */
  recencyHalfLifeYears: number;
}

export interface DebugLogEntry {
  id: string;
  timestamp: string;
  endpoint: string;
  /** Parsed model JSON (or raw model text). Never the HTTP API envelope. */
  response: unknown | null;
  error?: string;
  status: "pending" | "success" | "error";
  events: { timestamp: string; message: string }[];
  systemPrompt?: string;
  userPrompt?: string;
  model?: string;
  temperature?: number;
  responseMimeType?: string;
  responseJsonSchema?: unknown;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export interface CvBulletPoint {
  id: string;
  text: string;
  importance: number;
  topic?: string;
}

export interface CvExperienceEntry {
  id: string;
  category: string;
  categories?: string[];
  title: string;
  subtitle: string;
  dateRange: string;
  location: string;
  partTime?: boolean;
  summary?: string;
  bulletPoints: CvBulletPoint[];
  requestedBulletCount?: number;
  relevanceScore: number;
  sortDate: number;
  sourceIds?: string[];
  merged?: boolean;
}

export interface CvAttributeEntry {
  id: string;
  category: string;
  label: string;
  relevanceScore: number;
}

export interface RenderedCv {
  basics: Basics;
  label: string;
  summary: string;
  experiences: CvExperienceEntry[];
  attributeSections: {
    id: string;
    category: string;
    items: { id: string; text: string }[];
    order?: number;
    /** Max item importance in this section (for page-fit competition). */
    relevanceScore?: number;
  }[];
  /** 0 = omit; used by page-fit. */
  summaryImportance?: number;
  categoryOrders?: Record<string, number>;
  uiLabels?: {
    at?: string;
    attributesHeading?: string;
    sectionTitles?: Record<string, string>;
  };
}

/** Display labels for known source types (parsed biography grouping). */
export const SOURCE_TYPE_LABELS: Record<string, string> = {
  work: "Work Experience",
  education: "Education",
  volunteer: "Volunteering",
  extracurriculars: "Extracurriculars",
  events: "Events",
  competitions: "Competitions",
  networking: "Networking",
  research: "Research",
  projects: "Projects",
  experience: "Experience",
  sports: "Sports",
  skills: "Skills",
  tools: "Tools",
  interests: "Interests",
  certificates: "Certificates",
  awards: "Awards",
  publications: "Publications",
  references: "References",
  languages: "Languages",
};

/** @deprecated Use SOURCE_TYPE_LABELS. */
export const CATEGORY_LABELS = SOURCE_TYPE_LABELS;

export const EXPERIENCE_CATEGORIES: ExperienceCategoryKey[] = [
  "work",
  "education",
  "volunteer",
  "extracurriculars",
  "events",
  "research",
  "projects",
];

export const ATTRIBUTE_CATEGORIES: AttributeCategoryKey[] = [
  "skills",
  "tools",
  "interests",
  "certificates",
  "awards",
  "publications",
  "references",
  "languages",
  "sports",
];

export function sourceTypeLabel(type: string): string {
  return (
    SOURCE_TYPE_LABELS[type] ??
    type.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}
