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

  const llmResponse = await callLlm(llmRequest);
  const parsed = extractJsonFromResponse(llmResponse.content);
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

    const first = await requestScores(userPayload);
    let scores = first.scores;

    const missing = missingScoreIds(analysis, scores);
    if (missing.experienceIds.length > 0 || missing.attributeIds.length > 0) {
      const retryPayload = filterScoreUserPayload(
        userPayload,
        missing.experienceIds,
        missing.attributeIds,
      );
      const retryHasWork =
        (Array.isArray(retryPayload.experiences) &&
          retryPayload.experiences.length > 0) ||
        (Array.isArray(retryPayload.attributes) &&
          retryPayload.attributes.length > 0);
      if (retryHasWork) {
        try {
          const retry = await requestScores(retryPayload);
          scores = mergeScoreResponses(scores, retry.scores);
        } catch {
          // Keep the first valid scores if the follow-up call fails.
        }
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
