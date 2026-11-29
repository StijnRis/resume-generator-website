/** JSON schemas for Gemini structured output (responseJsonSchema). */

/** Scores only (bullets, attributes): reasons are omitted to keep output small. */
const scoreOnlyProperties = {
  relevance: { type: "integer", minimum: 0, maximum: 10 },
  impact: { type: "integer", minimum: 0, maximum: 10 },
  uniqueness: { type: "integer", minimum: 0, maximum: 10 },
} as const;

/** Scores plus one-sentence reasons (experiences only). */
const dualScoreProperties = {
  relevance: { type: "integer", minimum: 0, maximum: 10 },
  relevance_reason: { type: "string" },
  impact: { type: "integer", minimum: 0, maximum: 10 },
  impact_reason: { type: "string" },
  uniqueness: { type: "integer", minimum: 0, maximum: 10 },
  uniqueness_reason: { type: "string" },
} as const;

export const relevanceResponseSchema = {
  type: "object",
  properties: {
    experience_analysis: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          category: { type: "string" },
          title: { type: "string" },
          organization: { type: "string" },
          location: { type: "string" },
          bullets: {
            type: "array",
            minItems: 5,
            maxItems: 5,
            items: {
              type: "object",
              properties: {
                text: { type: "string" },
              },
              required: ["text"],
              additionalProperties: false,
            },
          },
        },
        required: ["id", "category", "title", "bullets"],
        additionalProperties: false,
      },
    },
    attribute_analysis: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          category: { type: "string" },
        },
        required: ["id", "category"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
  },
  required: ["experience_analysis", "attribute_analysis", "summary"],
  additionalProperties: false,
} as const;

/** Max scored items per LLM call; fewer, larger calls suit free-tier rate limits. */
export const SCORE_BATCH_SIZE = 150;
export const SCORE_MAX_EXPERIENCES = SCORE_BATCH_SIZE;
export const SCORE_MAX_ATTRIBUTES = SCORE_BATCH_SIZE;
export const SCORE_MAX_BULLETS = 15;

export const scoreResponseSchema = {
  type: "object",
  properties: {
    experiences: {
      type: "array",
      maxItems: SCORE_MAX_EXPERIENCES,
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          ...dualScoreProperties,
          bullets: {
            type: "array",
            maxItems: SCORE_MAX_BULLETS,
            items: {
              type: "object",
              properties: scoreOnlyProperties,
              required: ["relevance", "impact", "uniqueness"],
              additionalProperties: false,
            },
          },
        },
        required: [
          "id",
          "relevance",
          "relevance_reason",
          "impact",
          "impact_reason",
          "uniqueness",
          "uniqueness_reason",
          "bullets",
        ],
        additionalProperties: false,
      },
    },
    attributes: {
      type: "array",
      maxItems: SCORE_MAX_ATTRIBUTES,
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          ...scoreOnlyProperties,
        },
        required: ["id", "relevance", "impact", "uniqueness"],
        additionalProperties: false,
      },
    },
  },
  required: ["experiences", "attributes"],
  additionalProperties: false,
} as const;

export const mergeProposalResponseSchema = {
  type: "object",
  properties: {
    merges: {
      type: "array",
      items: {
        type: "object",
        properties: {
          member_ids: {
            type: "array",
            minItems: 2,
            items: { type: "string" },
          },
          reason: { type: "string" },
        },
        required: ["member_ids", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["merges"],
  additionalProperties: false,
} as const;

export const biographyMappingResponseSchema = {
  type: "object",
  additionalProperties: { type: "string" },
} as const;

export const experienceTextResponseSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    bullet_points: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["summary", "bullet_points"],
  additionalProperties: false,
} as const;

export const summaryResponseSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
  },
  required: ["summary"],
  additionalProperties: false,
} as const;

export const batchedCvTextResponseSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    experiences: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          bullets: {
            type: "array",
            minItems: 5,
            maxItems: 5,
            items: {
              type: "object",
              properties: {
                text: { type: "string" },
              },
              required: ["text"],
              additionalProperties: false,
            },
          },
          title: { type: "string" },
          organization: { type: "string" },
          location: { type: "string" },
        },
        required: ["id", "title", "bullets"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "experiences"],
  additionalProperties: false,
} as const;

export const uiLabelsResponseSchema = {
  type: "object",
  properties: {
    at: { type: "string" },
    present: { type: "string" },
    starting: { type: "string" },
    expected: { type: "string" },
    attributesHeading: { type: "string" },
  },
  required: ["at", "present", "starting", "expected", "attributesHeading"],
  additionalProperties: false,
} as const;

export const translateResponseSchema = {
  type: "object",
  properties: {
    translations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          original: { type: "string" },
          translated: { type: "string" },
        },
        required: ["original", "translated"],
        additionalProperties: false,
      },
    },
  },
  required: ["translations"],
  additionalProperties: false,
} as const;
