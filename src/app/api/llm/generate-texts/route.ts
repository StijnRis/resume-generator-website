import { NextResponse } from "next/server";

import { normalizeAnalysis } from "@/lib/analysis/experience-score";
import { mergeExperienceDataForLlm } from "@/lib/analysis/merge-experience-data";
import {
  buildExperienceUnits,
  getUnitBullets,
  getUnitCvId,
} from "@/lib/analysis/merges";
import { logRouteError } from "@/lib/api/log-error";
import {
  getExperienceItemById,
  getExperienceOrganization,
} from "@/lib/biography/lookup";
import { formatMergedDateRange, isOngoingExperience } from "@/lib/formatting/dates";
import { formatLocationString } from "@/lib/formatting/location";
import {
  getSharedLocation,
  getSharedOrganization,
} from "@/lib/cv/merged-meta";
import { languageLabel } from "@/lib/language";
import { callLlm, extractJsonFromResponse, llmDebugPayload } from "@/lib/llm/server";
import { GENERATE_TEXTS_PROMPT } from "@/lib/llm/prompts";
import { batchedCvTextResponseSchema } from "@/lib/llm/schemas";
import { validateWithSchema } from "@/lib/validation";
import type {
  BatchedCvTextGeneration,
  Biography,
  GeneratedCvExperienceText,
  HighLevelAnalysis,
} from "@/lib/types";

interface GenerateTextsRequest {
  jobDescription: string;
  biography: Biography;
  analysis: HighLevelAnalysis;
  language?: string;
}

const ROUTE = "POST /api/llm/generate-texts";

function experienceDataForLlm(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const { id: _id, ...rest } = record;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value == null || value === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GenerateTextsRequest;
    const { jobDescription, biography, analysis, language = "eng" } = body;

    if (!jobDescription?.trim()) {
      return NextResponse.json(
        { error: "jobDescription is required" },
        { status: 400 },
      );
    }

    if (!biography || !analysis) {
      return NextResponse.json(
        { error: "biography and analysis are required" },
        { status: 400 },
      );
    }

    const normalized = normalizeAnalysis(analysis);
    const units = buildExperienceUnits(normalized);

    const experiencesToGenerate = units
      .map((unit) => {
        const cvId = getUnitCvId(unit);

        if (unit.type === "single") {
          const experienceData = getExperienceItemById(
            biography,
            unit.item.category,
            unit.item.id,
          );
          if (!experienceData) return null;

          return {
            id: cvId,
            category: unit.item.category,
            tense: isOngoingExperience(
              experienceData.end_date as string | null | undefined,
            )
              ? "present"
              : "past",
            organization_shared:
              getExperienceOrganization(
                experienceData,
                unit.item.category,
              ) || null,
            location_shared:
              formatLocationString(String(experienceData.location ?? "")) ||
              null,
            data: experienceDataForLlm(experienceData),
          };
        }

        const members = unit.items
          .map((item) => {
            const data = getExperienceItemById(
              biography,
              item.category,
              item.id,
            );
            if (!data) return null;
            return { category: item.category, data };
          })
          .filter(
            (member): member is { category: string; data: Record<string, unknown> } =>
              member != null,
          );

        if (members.length === 0) return null;

        const memberData = members.map((member) => member.data);
        const starts = memberData.map((data) => String(data.start_date ?? ""));
        const ends = memberData.map(
          (data) => data.end_date as string | null | undefined,
        );
        const locations = memberData.map((data) =>
          formatLocationString(String(data.location ?? "")),
        );
        const organizations = unit.items.map((item) => {
          const data = getExperienceItemById(
            biography,
            item.category,
            item.id,
          );
          return getExperienceOrganization(data, item.category);
        });

        const sharedLocation = getSharedLocation(locations);
        const sharedOrganization = getSharedOrganization(organizations);
        const mergedData = mergeExperienceDataForLlm(memberData);
        const tense = ends.every((end) => isOngoingExperience(end))
          ? "present"
          : "past";

        return {
          id: cvId,
          category: unit.items[0].category,
          is_merged: true,
          tense,
          date_range: formatMergedDateRange(starts, ends),
          organization_shared: sharedOrganization,
          location_shared: sharedLocation,
          location_needs_generic:
            sharedLocation == null && locations.some(Boolean),
          member_locations: [...new Set(locations.filter(Boolean))],
          data: experienceDataForLlm(mergedData),
        };
      })
      .filter(Boolean);

    const langName = languageLabel(language);
    const userPayload = {
      job_description: jobDescription,
      output_language: langName,
      biography_summary: biography.summary,
      label: biography.label,
      experiences_to_generate: experiencesToGenerate,
    };

    const llmRequest = {
      messages: [
        { role: "system" as const, content: GENERATE_TEXTS_PROMPT },
        {
          role: "user" as const,
          content: JSON.stringify(userPayload),
        },
      ],
      responseFormat: "json_object" as const,
      responseJsonSchema: batchedCvTextResponseSchema as unknown as Record<
        string,
        unknown
      >,
      temperature: 0.4,
    };

    const llmResponse = await callLlm(llmRequest);
    const parsed = extractJsonFromResponse(llmResponse.content);
    const validation = validateWithSchema<BatchedCvTextGeneration>(
      "batchedCvText",
      parsed,
    );

    if (!validation.valid || !validation.data) {
      console.error(`[API ${ROUTE}] Invalid generated texts:`, {
        errors: validation.errorItems,
        raw: llmResponse.content,
      });

      return NextResponse.json(
        {
          error: `Invalid CV text from LLM: ${validation.errorMessage}`,
          validationErrors: validation.errorItems,
          raw: llmResponse.content,
          debug: llmDebugPayload(llmRequest, llmResponse),
        },
        { status: 422 },
      );
    }

    const bulletsByUnit = new Map(
      units.map((unit) => [getUnitCvId(unit), getUnitBullets(unit)]),
    );

    const experiences: Record<string, GeneratedCvExperienceText> = {};

    for (const entry of validation.data.experiences) {
      const sourceBullets = bulletsByUnit.get(entry.id) ?? [];
      const bullets: Record<string, string> = {};
      entry.bullets.forEach((bullet, index) => {
        const text = bullet.text?.trim();
        if (!text) return;
        const candidate = sourceBullets[index];
        const id = candidate?.id || `${entry.id}-b${index + 1}`;
        bullets[id] = text;
      });
      experiences[entry.id] = {
        bullets,
        ...(entry.title ? { title: entry.title.trim() } : {}),
        ...(entry.organization
          ? { organization: entry.organization.trim() }
          : {}),
        ...(entry.location ? { location: entry.location.trim() } : {}),
      };
    }

    return NextResponse.json({
      summary: validation.data.summary,
      experiences,
      debug: llmDebugPayload(llmRequest, llmResponse),
    });
  } catch (error) {
    const message = logRouteError(ROUTE, error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
