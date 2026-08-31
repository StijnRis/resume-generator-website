import { NextResponse } from "next/server";

import { logRouteError } from "@/lib/api/log-error";
import { finalizeProposedAttributeMerges } from "@/lib/analysis/attribute-merges";
import { collectBiographyAttributes } from "@/lib/biography/harvest-skills";
import { injectBiographyIds } from "@/lib/biography/inject-ids";
import { buildAttributeMergeUserPayload } from "@/lib/biography/llm-payload";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { ATTRIBUTE_MERGE_PROMPT } from "@/lib/llm/prompts";
import { mergeProposalResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type { Biography, MergeProposalResponse } from "@/lib/types";

const ROUTE = "POST /api/llm/merge-attributes";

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
    const userPayload = buildAttributeMergeUserPayload(
      jobDescription,
      biographyWithSkills,
    );

    const llmRequest = {
      messages: [
        { role: "system" as const, content: ATTRIBUTE_MERGE_PROMPT },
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
          error: `Invalid attribute merges from LLM: ${validation.errorMessage}`,
          validationErrors: validation.errorItems,
          raw: llmResponse.content,
          debug: llmDebugPayload(llmRequest, llmResponse),
        },
        { status: 422 },
      );
    }

    const merges = finalizeProposedAttributeMerges(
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
