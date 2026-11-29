import { NextResponse } from "next/server";

import { logRouteError } from "@/lib/api/log-error";
import {
  mergeScoreResponses,
  missingScoreIds,
} from "@/lib/analysis/apply-scores";
import {
  buildScoreUserPayload,
  filterScoreUserPayload,
} from "@/lib/analysis/generated-texts";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { SCORE_PROMPT } from "@/lib/llm/prompts";
import { scoreResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type {
  Biography,
  GeneratedCvTexts,
  HighLevelAnalysis,
  ScoreResponse,
} from "@/lib/types";

const ROUTE = "POST /api/llm/score";

async function requestScores(
  userPayload: Record<string, unknown>,
): Promise<{
  scores: ScoreResponse;
  llmRequest: Parameters<typeof callLlm>[0];
  llmResponse: Awaited<ReturnType<typeof callLlm>>;
}> {
  const llmRequest = {
    messages: [
      { role: "system" as const, content: SCORE_PROMPT },
      { role: "user" as const, content: JSON.stringify(userPayload) },
    ],
    responseFormat: "json_object" as const,
    responseJsonSchema: scoreResponseSchema as unknown as Record<
      string,
      unknown
    >,
    temperature: 0,
    maxOutputTokens: 32768,
  };

  // Large payloads can yield truncated / malformed JSON; retry once.
  let llmResponse = await callLlm(llmRequest);
  let parsed: unknown;
  try {
    parsed = extractJsonFromResponse(llmResponse.content);
  } catch {
    llmResponse = await callLlm({ ...llmRequest, temperature: 0.2 });
    try {
      parsed = extractJsonFromResponse(llmResponse.content);
    } catch {
      const error = new Error(
        `Model returned invalid JSON (finishReason: ${llmResponse.finishReason ?? "unknown"}, ${llmResponse.content.length} chars)`,
      ) as Error & {
        validationErrors: unknown;
        raw: string;
        debug: ReturnType<typeof llmDebugPayload>;
      };
      error.validationErrors = [];
      error.raw = llmResponse.content;
      error.debug = llmDebugPayload(llmRequest, llmResponse);
      throw error;
    }
  }
  const validation = validateWithSchema<ScoreResponse>("scores", parsed);

  if (!validation.valid || !validation.data) {
    const error = new Error(
      `Invalid scores from LLM: ${validation.errorMessage}`,
    ) as Error & {
      validationErrors: unknown;
      raw: string;
      debug: ReturnType<typeof llmDebugPayload>;
    };
    error.validationErrors = validation.errorItems;
    error.raw = llmResponse.content;
    error.debug = llmDebugPayload(llmRequest, llmResponse);
    throw error;
  }

  return { scores: validation.data, llmRequest, llmResponse };
}

/** Max scored items (experience + bullets, or attributes) per LLM call. */
const MAX_ITEMS_PER_BATCH = 60;

function splitScorePayload(
  payload: Record<string, unknown>,
): Record<string, unknown>[] {
  const experiences = Array.isArray(payload.experiences)
    ? (payload.experiences as { bullets?: unknown[] }[])
    : [];
  const attributes = Array.isArray(payload.attributes)
    ? payload.attributes
    : [];
  const batches: Record<string, unknown>[] = [];

  let current: typeof experiences = [];
  let size = 0;
  for (const experience of experiences) {
    const weight = 1 + (experience.bullets?.length ?? 0);
    if (current.length > 0 && size + weight > MAX_ITEMS_PER_BATCH) {
      batches.push({ ...payload, experiences: current, attributes: [] });
      current = [];
      size = 0;
    }
    current.push(experience);
    size += weight;
  }
  if (current.length > 0) {
    batches.push({ ...payload, experiences: current, attributes: [] });
  }

  for (let i = 0; i < attributes.length; i += MAX_ITEMS_PER_BATCH) {
    batches.push({
      ...payload,
      experiences: [],
      attributes: attributes.slice(i, i + MAX_ITEMS_PER_BATCH),
    });
  }
  return batches;
}

async function requestScoresBatched(
  payload: Record<string, unknown>,
): Promise<{
  first: Awaited<ReturnType<typeof requestScores>>;
  scores: ScoreResponse;
}> {
  const batches = splitScorePayload(payload);
  if (batches.length === 0) {
    throw new Error("Nothing to score");
  }
  // Sequential: free-tier Gemini keys have low requests-per-minute limits.
  const results: PromiseSettledResult<
    Awaited<ReturnType<typeof requestScores>>
  >[] = [];
  for (const batch of batches) {
    try {
      results.push({ status: "fulfilled", value: await requestScores(batch) });
    } catch (reason) {
      results.push({ status: "rejected", reason });
    }
  }
  const fulfilled = results.filter(
    (result): result is PromiseFulfilledResult<
      Awaited<ReturnType<typeof requestScores>>
    > => result.status === "fulfilled",
  );
  if (fulfilled.length === 0) {
    // Surface the first failure (keeps 422 debug info when present).
    throw (results[0] as PromiseRejectedResult).reason;
  }
  // Failed batches are picked up by the missing-ids retry in the caller.
  let scores: ScoreResponse = { experiences: [], attributes: [] };
  for (const result of fulfilled) {
    scores = mergeScoreResponses(scores, result.value.scores);
  }
  return { first: fulfilled[0].value, scores };
}

export async function POST(request: Request) {
  try {
    const { jobDescription, analysis, texts, biography } =
      (await request.json()) as {
        jobDescription: string;
        analysis: HighLevelAnalysis;
        texts: GeneratedCvTexts;
        biography?: Biography;
      };

    if (!jobDescription?.trim()) {
      return NextResponse.json(
        { error: "jobDescription is required" },
        { status: 400 },
      );
    }
    if (!analysis || !texts) {
      return NextResponse.json(
        { error: "analysis and texts are required" },
        { status: 400 },
      );
    }

    const userPayload = buildScoreUserPayload(
      jobDescription,
      analysis,
      texts,
      biography,
    );

    // Nothing to score: skip the LLM call (it returns empty output → 500).
    const hasItems = (value: unknown) =>
      Array.isArray(value) && value.length > 0;
    if (!hasItems(userPayload.experiences) && !hasItems(userPayload.attributes)) {
      return NextResponse.json({
        scores: { experiences: [], attributes: [] } satisfies ScoreResponse,
      });
    }

    // Score in batches: one call for everything exceeds the output token cap
    // (≈400 items × 6 fields) and yields truncated, unparseable JSON.
    const { first, scores: batched } = await requestScoresBatched(userPayload);
    let scores = batched;

    const missing = missingScoreIds(analysis, scores);
    if (missing.experienceIds.length > 0 || missing.attributeIds.length > 0) {
      const retryPayload = filterScoreUserPayload(
        userPayload,
        missing.experienceIds,
        missing.attributeIds,
      );
      try {
        const retry = await requestScoresBatched(retryPayload);
        scores = mergeScoreResponses(scores, retry.scores);
      } catch {
        // Keep the first valid scores if the follow-up call fails.
      }
    }

    return NextResponse.json({
      scores,
      debug: llmDebugPayload(first.llmRequest, first.llmResponse),
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "validationErrors" in error &&
      "debug" in error
    ) {
      const scoredError = error as Error & {
        validationErrors: unknown;
        raw: string;
        debug: ReturnType<typeof llmDebugPayload>;
      };
      return NextResponse.json(
        {
          error: scoredError.message,
          validationErrors: scoredError.validationErrors,
          raw: scoredError.raw,
          debug: scoredError.debug,
        },
        { status: 422 },
      );
    }
    const message = logRouteError(ROUTE, error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
