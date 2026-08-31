import { NextResponse } from "next/server";

import { logRouteError } from "@/lib/api/log-error";
import { finalizeProposedExperienceMerges } from "@/lib/analysis/merges";
import { collectBiographyAttributes } from "@/lib/biography/harvest-skills";
import { injectBiographyIds } from "@/lib/biography/inject-ids";
import { buildExperienceMergeUserPayload } from "@/lib/biography/llm-payload";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { EXPERIENCE_MERGE_PROMPT } from "@/lib/llm/prompts";
import { mergeProposalResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type { Biography, MergeProposalResponse } from "@/lib/types";

const ROUTE = "POST /api/llm/merge-experiences";

export async function POST(request: Request) {
  try {
    const { jobDescription, biography } = (await request.json()) as {
      jobDescription: string;
      biography: Biography;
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
    const userPayload = buildExperienceMergeUserPayload(
      jobDescription,
      biographyWithSkills,
    );

    const llmRequest = {
      messages: [
        { role: "system" as const, content: EXPERIENCE_MERGE_PROMPT },
        { role: "user" as const, content: JSON.stringify(userPayload) },
      ],
      responseFormat: "json_object" as const,
      responseJsonSchema: mergeProposalResponseSchema as unknown as Record<
        string,
        unknown
      >,
      temperature: 0,
    };

    const llmResponse = await callLlm(llmRequest);

    const parsed = extractJsonFromResponse(llmResponse.content);
    const validation = validateWithSchema<MergeProposalResponse>(
      "merges",
      parsed,
    );

    if (!validation.valid || !validation.data) {
      return NextResponse.json(
        {
          error: `Invalid experience merges from LLM: ${validation.errorMessage}`,
          validationErrors: validation.errorItems,
          raw: llmResponse.content,
          debug: llmDebugPayload(llmRequest, llmResponse),
        },
        { status: 422 },
      );
    }

    const merges = finalizeProposedExperienceMerges(
      biographyWithSkills,
      validation.data.merges,
    );

    return NextResponse.json({
      merges,
      debug: llmDebugPayload(llmRequest, llmResponse),
    });
  } catch (error) {
    const message = logRouteError(ROUTE, error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
