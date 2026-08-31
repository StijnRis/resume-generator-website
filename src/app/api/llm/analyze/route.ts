import { NextResponse } from "next/server";

import { logRouteError } from "@/lib/api/log-error";
import { structureLlmAnalysis } from "@/lib/analysis/complete-analysis";
import {
  mapGenerateResponseToAnalysis,
  textsFromGenerateResponse,
} from "@/lib/analysis/generated-texts";
import { sanitizeProposedExperienceMerges } from "@/lib/analysis/merges";
import { finalizeProposedAttributeMerges } from "@/lib/analysis/attribute-merges";
import { normalizeAnalysis } from "@/lib/analysis/experience-score";
import { collectBiographyAttributes } from "@/lib/biography/harvest-skills";
import { injectBiographyIds } from "@/lib/biography/inject-ids";
import { buildAnalyzeUserPayload } from "@/lib/biography/llm-payload";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { ANALYSIS_PROMPT } from "@/lib/llm/prompts";
import { relevanceResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type {
  AttributeMergeGroup,
  Biography,
  ExperienceMergeGroup,
  GenerateAnalysisResponse,
} from "@/lib/types";

const ROUTE = "POST /api/llm/analyze";

export async function POST(request: Request) {
  try {
    const {
      jobDescription,
      biography,
      experienceMerges = [],
      attributeMerges = [],
      language = "eng",
    } = (await request.json()) as {
      jobDescription: string;
      biography: Biography;
      experienceMerges?: ExperienceMergeGroup[];
      attributeMerges?: AttributeMergeGroup[];
      language?: string;
    };

    if (!jobDescription?.trim()) {
      return NextResponse.json(
        { error: "jobDescription is required" },
        { status: 400 },
      );
    }

    if (!biography) {
      return NextResponse.json(
        { error: "biography is required" },
        { status: 400 },
      );
    }

    const biographyWithSkills = await injectBiographyIds(
      collectBiographyAttributes(biography),
    );
    const safeExperienceMerges = sanitizeProposedExperienceMerges(
      biographyWithSkills,
      experienceMerges,
    );
    const safeAttributeMerges = finalizeProposedAttributeMerges(
      biographyWithSkills,
      attributeMerges,
    );
    const userPayload = buildAnalyzeUserPayload(
      jobDescription,
      biographyWithSkills,
      safeExperienceMerges,
      safeAttributeMerges,
      language,
    );

    const llmRequest = {
      messages: [
        { role: "system" as const, content: ANALYSIS_PROMPT },
        {
          role: "user" as const,
          content: JSON.stringify(userPayload),
        },
      ],
      responseFormat: "json_object" as const,
      responseJsonSchema: relevanceResponseSchema as unknown as Record<
        string,
        unknown
      >,
      temperature: 0.4,
    };

    const llmResponse = await callLlm(llmRequest);

    const parsed = extractJsonFromResponse(llmResponse.content);
    const validation = validateWithSchema<GenerateAnalysisResponse>(
      "relevance",
      parsed,
    );

    if (!validation.valid || !validation.data) {
      console.error(`[API ${ROUTE}] Invalid LLM analysis:`, {
        errors: validation.errorItems,
        raw: llmResponse.content,
      });

      return NextResponse.json(
        {
          error: `Invalid analysis from LLM: ${validation.errorMessage}`,
          validationErrors: validation.errorItems,
          raw: llmResponse.content,
          debug: llmDebugPayload(llmRequest, llmResponse),
        },
        { status: 422 },
      );
    }

    const analysis = structureLlmAnalysis(
      biographyWithSkills,
      normalizeAnalysis(mapGenerateResponseToAnalysis(validation.data)),
      safeExperienceMerges,
      safeAttributeMerges,
    );
    const texts = textsFromGenerateResponse(validation.data, analysis);

    return NextResponse.json({
      analysis,
      texts,
      debug: llmDebugPayload(llmRequest, llmResponse),
    });
  } catch (error) {
    const message = logRouteError(ROUTE, error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
