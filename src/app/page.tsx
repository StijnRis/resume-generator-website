"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { AnalysisSection } from "@/components/AnalysisSection";
import { CvPreviewSection } from "@/components/CvPreviewSection";
import { SettingsSection } from "@/components/SettingsSection";
import { applyAnonymousMode } from "@/lib/biography/anonymous";
import { collectBiographyAttributes } from "@/lib/biography/harvest-skills";
import { injectBiographyIds } from "@/lib/biography/inject-ids";
import {
  buildAnalyzeUserPayload,
  buildAttributeMergeUserPayload,
  buildExperienceMergeUserPayload,
} from "@/lib/biography/llm-payload";
import {
  applyScoreResponse,
  recomputeAnalysisRecency,
  rescaleAnalysisImportance,
} from "@/lib/analysis/apply-scores";
import {
  RECENCY_HALF_LIFE_YEARS,
  recencyHalfLifeFromBiography,
} from "@/lib/analysis/dual-score";
import { finalizeScoredAnalysis, orderAttributesByImportance } from "@/lib/analysis/complete-analysis";
import { buildScoreUserPayload } from "@/lib/analysis/generated-texts";
import { applyContactSettings, emptyContactDetails } from "@/lib/formatting/header-contacts";
import {
  applyTranslationMappings,
  collectTranslatableCvStrings,
} from "@/lib/cv/copied-strings";
import { apiCall, useDebug } from "@/lib/debug/context";
import { DEFAULT_UI_LABELS, mergeUiLabels } from "@/lib/formatting/ui-labels";
import {
  ANALYSIS_PROMPT,
  ATTRIBUTE_MERGE_PROMPT,
  EXPERIENCE_MERGE_PROMPT,
  SCORE_PROMPT,
} from "@/lib/llm/prompts";
import type {
  AttributeMergeGroup,
  Biography,
  ExperienceMergeGroup,
  GenerationSettings,
  GeneratedCvTexts,
  HighLevelAnalysis,
  ScoreResponse,
  TranslationMapping,
} from "@/lib/types";

export default function HomePage() {
  const debug = useDebug();
  const pipelineGeneration = useRef(0);

  const [settings, setSettings] = useState<GenerationSettings>({
    jobDescription: "",
    anonymousMode: false,
    pageCount: 2,
    contacts: emptyContactDetails(),
    language: "eng",
    scoreCombine: "product",
    recencyHalfLifeYears: RECENCY_HALF_LIFE_YEARS,
  });

  const [biography, setBiography] = useState<Biography | null>(null);
  const [conversionMessage, setConversionMessage] = useState<string | null>(
    null,
  );

  const [analysis, setAnalysis] = useState<HighLevelAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [generatedTexts, setGeneratedTexts] = useState<GeneratedCvTexts | null>(
    null,
  );
  const [generating, setGenerating] = useState(false);
  const [contentScrollToId, setContentScrollToId] = useState<string | null>(
    null,
  );
  const [cvScrollToId, setCvScrollToId] = useState<string | null>(null);
  const [placedBulletCounts, setPlacedBulletCounts] = useState<
    Record<string, number>
  >({});

  const effectiveBiography = useMemo(() => {
    if (!biography) return null;
    if (settings.anonymousMode) {
      const base = applyAnonymousMode(biography);
      const urlContacts = settings.contacts.filter((entry) => {
        const value = entry.value.trim();
        return /linkedin\.com|github\.com/i.test(value);
      });
      // Apply URL contacts onto profiles, but rebuild header from anonymous
      // basics so email/phone placeholders stay on the resume.
      const withProfiles = applyContactSettings(base, urlContacts);
      const { header_contacts: _ignored, ...basicsWithoutHeader } =
        withProfiles.basics;
      return {
        ...withProfiles,
        basics: {
          ...basicsWithoutHeader,
          header_contacts: undefined,
        },
      };
    }
    return applyContactSettings(biography, settings.contacts);
  }, [biography, settings]);

  const canAnalyze =
    !!effectiveBiography && settings.jobDescription.trim().length > 0;

  const injectIdsAndStore = useCallback(async (bio: Biography) => {
    const withSkills = collectBiographyAttributes(bio);
    const withIds = await injectBiographyIds(withSkills);
    setBiography(withIds);
    return withIds;
  }, []);

  const handleBiographyChange = useCallback(
    async (bio: Biography, _json: string) => {
      setAnalysis(null);
      setGeneratedTexts(null);
      await injectIdsAndStore(bio);
      setSettings((prev) => ({
        ...prev,
        recencyHalfLifeYears: recencyHalfLifeFromBiography(bio),
      }));
    },
    [injectIdsAndStore],
  );

  const scoreAndPublish = useCallback(
    async (
      bio: Biography,
      nextAnalysis: HighLevelAnalysis,
      texts: GeneratedCvTexts,
      translations?: Promise<GeneratedCvTexts>,
      generation = pipelineGeneration.current,
    ) => {
      let translatedTexts: GeneratedCvTexts | null = null;
      let published = false;
      if (translations) {
        void translations
          .then((mapped) => {
            if (pipelineGeneration.current !== generation) return;
            translatedTexts = mapped;
            if (published) setGeneratedTexts(mapped);
          })
          .catch(() => {
            // Logged in debug panel
          });
      }

      const scoreUserPayload = buildScoreUserPayload(
        settings.jobDescription,
        nextAnalysis,
        texts,
        bio,
      );
      const scoreResult = await apiCall<{ scores: ScoreResponse }>(
        "/api/llm/score",
        {
          jobDescription: settings.jobDescription,
          analysis: nextAnalysis,
          texts,
          biography: bio,
        },
        debug,
        {
          systemPrompt: SCORE_PROMPT,
          userPrompt: JSON.stringify(scoreUserPayload, null, 2),
        },
      );
      if (pipelineGeneration.current !== generation) return;

      const scored = finalizeScoredAnalysis(
        bio,
        applyScoreResponse(
          nextAnalysis,
          scoreResult.scores,
          bio,
          settings.scoreCombine,
          settings.recencyHalfLifeYears,
        ),
        settings.pageCount,
      );

      setAnalysis(scored);
      published = true;
      if (!translatedTexts) {
        setGeneratedTexts({
          ...texts,
          attributes: texts.attributes ?? generatedTexts?.attributes,
          uiLabels: mergeUiLabels(undefined),
          translations: [],
          language: settings.language,
        });
      } else {
        setGeneratedTexts(translatedTexts);
      }
    },
    [
      debug,
      generatedTexts?.attributes,
      settings.jobDescription,
      settings.language,
      settings.pageCount,
      settings.scoreCombine,
      settings.recencyHalfLifeYears,
    ],
  );

  const startTranslations = useCallback(
    async (
      bio: Biography,
      nextAnalysis: HighLevelAnalysis,
      texts: GeneratedCvTexts,
      language: string,
      uiPromise?: Promise<{
        uiLabels: GeneratedCvTexts["uiLabels"];
        translations: TranslationMapping[];
      }>,
    ): Promise<GeneratedCvTexts> => {
      const strings = collectTranslatableCvStrings(bio, nextAnalysis, texts);
      const [uiResult, translated] = await Promise.all([
        uiPromise ??
          (language === "eng"
            ? Promise.resolve({
                uiLabels: DEFAULT_UI_LABELS,
                translations: [] as TranslationMapping[],
              })
            : apiCall<{
                uiLabels: GeneratedCvTexts["uiLabels"];
                translations: TranslationMapping[];
              }>("/api/llm/translate-ui-labels", { language }, debug)),
        language === "eng"
          ? Promise.resolve({ translations: [] as TranslationMapping[] })
          : apiCall<{
              translations: TranslationMapping[];
              language: string;
            }>("/api/llm/translate", { language, strings }, debug),
      ]);

      const withUi: GeneratedCvTexts = {
        ...texts,
        uiLabels: mergeUiLabels(uiResult.uiLabels),
        language,
      };
      return applyTranslationMappings(
        withUi,
        [...(uiResult.translations ?? []), ...translated.translations],
        language,
      );
    },
    [debug],
  );

  const translateCopiedStrings = useCallback(
    async (
      bio: Biography,
      nextAnalysis: HighLevelAnalysis,
      texts: GeneratedCvTexts,
      language: string,
    ) => {
      setGeneratedTexts(
        await startTranslations(bio, nextAnalysis, texts, language),
      );
    },
    [startTranslations],
  );

  const handleSettingsChange = useCallback(
    async (next: GenerationSettings) => {
      const previousLanguage = settings.language;
      setSettings(next);

      const formulaChanged = next.scoreCombine !== settings.scoreCombine;
      const halfLifeChanged =
        next.recencyHalfLifeYears !== settings.recencyHalfLifeYears;
      if ((formulaChanged || halfLifeChanged) && biography) {
        setAnalysis((prev) => {
          if (!prev) return prev;
          const withRecency = halfLifeChanged
            ? recomputeAnalysisRecency(
                prev,
                biography,
                next.recencyHalfLifeYears,
              )
            : prev;
          return orderAttributesByImportance(
            rescaleAnalysisImportance(withRecency, next.scoreCombine),
          );
        });
      }

      if (
        next.language !== previousLanguage &&
        biography &&
        analysis &&
        generatedTexts
      ) {
        try {
          await translateCopiedStrings(
            biography,
            analysis,
            generatedTexts,
            next.language,
          );
        } catch {
          // Logged in debug panel
        }
      }
    },
    [
      settings.language,
      settings.scoreCombine,
      settings.recencyHalfLifeYears,
      biography,
      analysis,
      generatedTexts,
      translateCopiedStrings,
    ],
  );

  const handleAnalyze = useCallback(async () => {
    if (!biography || !settings.jobDescription.trim()) return;

    const generation = ++pipelineGeneration.current;
    const language = settings.language;
    const uiLabelsPromise =
      language === "eng"
        ? Promise.resolve({
            uiLabels: DEFAULT_UI_LABELS,
            translations: [] as TranslationMapping[],
          })
        : apiCall<{
            uiLabels: GeneratedCvTexts["uiLabels"];
            translations: TranslationMapping[];
          }>("/api/llm/translate-ui-labels", { language }, debug);

    setAnalyzing(true);
    try {
      const withIds = await injectIdsAndStore(biography);

      const bioForApi = settings.anonymousMode
        ? applyAnonymousMode(withIds)
        : withIds;
      const mergeBody = {
        jobDescription: settings.jobDescription,
        biography: bioForApi,
      };

      const [experienceMergeResult, attributeMergeResult] = await Promise.all([
        apiCall<{ merges: ExperienceMergeGroup[] }>(
          "/api/llm/merge-experiences",
          mergeBody,
          debug,
          {
            systemPrompt: EXPERIENCE_MERGE_PROMPT,
            userPrompt: JSON.stringify(
              buildExperienceMergeUserPayload(
                settings.jobDescription,
                bioForApi,
              ),
              null,
              2,
            ),
          },
        ),
        apiCall<{ merges: AttributeMergeGroup[] }>(
          "/api/llm/merge-attributes",
          mergeBody,
          debug,
          {
            systemPrompt: ATTRIBUTE_MERGE_PROMPT,
            userPrompt: JSON.stringify(
              buildAttributeMergeUserPayload(
                settings.jobDescription,
                bioForApi,
              ),
              null,
              2,
            ),
          },
        ),
      ]);

      const experienceMerges = experienceMergeResult.merges ?? [];
      const attributeMerges = attributeMergeResult.merges ?? [];

      const analyzeUserPayload = buildAnalyzeUserPayload(
        settings.jobDescription,
        bioForApi,
        experienceMerges,
        attributeMerges,
        language,
      );
      const analyzeBody = {
        jobDescription: settings.jobDescription,
        biography: bioForApi,
        experienceMerges,
        attributeMerges,
        language,
      };

      const result = await apiCall<{
        analysis: HighLevelAnalysis;
        texts: GeneratedCvTexts;
      }>(
        "/api/llm/analyze",
        analyzeBody,
        debug,
        {
          systemPrompt: ANALYSIS_PROMPT,
          userPrompt: JSON.stringify(analyzeUserPayload, null, 2),
        },
      );

      const translations = startTranslations(
        bioForApi,
        result.analysis,
        result.texts,
        language,
        uiLabelsPromise,
      );

      setAnalyzing(false);
      setGenerating(true);
      try {
        await scoreAndPublish(
          bioForApi,
          result.analysis,
          result.texts,
          translations,
          generation,
        );
      } finally {
        setGenerating(false);
      }
    } catch {
      setAnalyzing(false);
      setGenerating(false);
    }
  }, [
    biography,
    settings.jobDescription,
    settings.anonymousMode,
    settings.language,
    debug,
    injectIdsAndStore,
    scoreAndPublish,
    startTranslations,
  ]);

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-6 space-y-6">
      <h1 className="text-2xl font-bold text-zinc-900">Resume Generator</h1>

      <SettingsSection
        settings={settings}
        onChange={handleSettingsChange}
        biography={biography}
        onBiographyChange={handleBiographyChange}
        conversionMessage={conversionMessage}
        onConversionMessage={setConversionMessage}
      />

      <div className="grid gap-4 lg:grid-cols-2 items-stretch h-[calc(100vh-6rem)] min-h-[560px]">
        <AnalysisSection
          analysis={analysis}
          biography={biography}
          loading={analyzing}
          generating={generating}
          onAnalyze={handleAnalyze}
          onAnalysisChange={setAnalysis}
          canAnalyze={canAnalyze}
          generatedTexts={generatedTexts}
          onGeneratedTextsChange={setGeneratedTexts}
          scrollToId={contentScrollToId}
          onScrollHandled={() => setContentScrollToId(null)}
          onContentItemClick={setCvScrollToId}
          placedBulletCounts={placedBulletCounts}
          recencyHalfLifeYears={settings.recencyHalfLifeYears}
        />

        <CvPreviewSection
          biography={effectiveBiography}
          analysis={analysis}
          generatedTexts={generatedTexts}
          loading={generating}
          pageCount={settings.pageCount}
          compact
          onExperienceClick={setContentScrollToId}
          scrollToId={cvScrollToId}
          onScrollHandled={() => setCvScrollToId(null)}
          onPlacedBulletCountsChange={setPlacedBulletCounts}
        />
      </div>
    </div>
  );
}
