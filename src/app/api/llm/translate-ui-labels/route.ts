import { NextResponse } from "next/server";

import { logRouteError } from "@/lib/api/log-error";
import { DEFAULT_UI_LABELS, mergeUiLabels } from "@/lib/formatting/ui-labels";
import { languageLabel } from "@/lib/language";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { UI_LABELS_PROMPT } from "@/lib/llm/prompts";
import { uiLabelsResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type { TranslationMapping } from "@/lib/types";

interface TranslateUiLabelsRequest {
  language: string;
}

const ROUTE = "POST /api/llm/translate-ui-labels";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TranslateUiLabelsRequest;
    const { language } = body;

    if (!language?.trim()) {
      return NextResponse.json(
        { error: "language is required" },
        { status: 400 },
      );
    }

    if (language === "eng") {
      return NextResponse.json({
        uiLabels: DEFAULT_UI_LABELS,
        translations: [] as TranslationMapping[],
        language,
      });
    }

    const userPayload = {
      target_language: languageLabel(language),
      english: {
        at: DEFAULT_UI_LABELS.at,
        present: DEFAULT_UI_LABELS.present,
        starting: DEFAULT_UI_LABELS.starting,
        expected: DEFAULT_UI_LABELS.expected,
        attributesHeading: DEFAULT_UI_LABELS.attributesHeading,
      },
    };

    const llmRequest = {
      messages: [
        { role: "system" as const, content: UI_LABELS_PROMPT },
        { role: "user" as const, content: JSON.stringify(userPayload) },
      ],
      responseFormat: "json_object" as const,
      responseJsonSchema: uiLabelsResponseSchema as unknown as Record<
        string,
        unknown
      >,
      temperature: 0.2,
    };

    const llmResponse = await callLlm(llmRequest);
    const parsed = extractJsonFromResponse(llmResponse.content);
    const validation = validateWithSchema<{
      at: string;
      present: string;
      starting: string;
      expected: string;
      attributesHeading: string;
    }>("uiLabels", parsed);

    const uiLabels = mergeUiLabels(
      validation.valid && validation.data ? validation.data : undefined,
    );

    const translations: TranslationMapping[] = [
      { original: DEFAULT_UI_LABELS.at, translated: uiLabels.at },
      {
        original: DEFAULT_UI_LABELS.attributesHeading,
        translated: uiLabels.attributesHeading,
      },
      { original: DEFAULT_UI_LABELS.present, translated: uiLabels.present },
      { original: DEFAULT_UI_LABELS.starting, translated: uiLabels.starting },
      { original: DEFAULT_UI_LABELS.expected, translated: uiLabels.expected },
    ].filter((entry) => entry.original !== entry.translated);

    return NextResponse.json({
      uiLabels,
      translations,
      language,
      debug: llmDebugPayload(llmRequest, llmResponse),
    });
  } catch (error) {
    const message = logRouteError(ROUTE, error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
