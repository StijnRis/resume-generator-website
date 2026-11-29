import { GoogleGenAI } from "@google/genai";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmRequest {
  messages: LlmMessage[];
  temperature?: number;
  responseFormat?: "json_object";
  responseJsonSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
}

export interface LlmResponse {
  content: string;
  model: string;
  /** Gemini finish reason, e.g. STOP or MAX_TOKENS (truncated output). */
  finishReason?: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/**
 * The only payload the AI debug panel is allowed to show.
 * Prompt in, model text out — never server-built analysis or other HTTP fields.
 */
export interface LlmDebugInfo {
  model: string;
  temperature: number;
  responseMimeType?: string;
  responseJsonSchema?: Record<string, unknown> | null;
  systemPrompt: string;
  userPrompt: string;
  usage?: LlmResponse["usage"];
  /** Gemini finish reason (e.g. MAX_TOKENS means the output was cut off). */
  finishReason?: string;
  /** Raw model text. */
  content?: string;
  /** Parsed JSON from the model, when the reply is JSON. */
  output?: unknown;
}

export function llmDebugPayload(
  request: LlmRequest,
  response?: Pick<LlmResponse, "model" | "usage" | "content" | "finishReason">,
): LlmDebugInfo {
  const systemPrompt =
    request.messages.find((message) => message.role === "system")?.content ??
    "";
  const userPrompt = request.messages
    .filter((message) => message.role !== "system")
    .map((message) => message.content)
    .join("\n\n");
  const usesJson =
    request.responseFormat === "json_object" ||
    Boolean(request.responseJsonSchema);

  let output: unknown;
  if (response?.content) {
    try {
      output = extractJsonFromResponse(response.content);
    } catch {
      output = undefined;
    }
  }

  return {
    model: response?.model ?? getModel(),
    temperature: request.temperature ?? 0.2,
    responseMimeType: usesJson ? "application/json" : undefined,
    responseJsonSchema: request.responseJsonSchema ?? null,
    systemPrompt,
    userPrompt,
    usage: response?.usage,
    finishReason: response?.finishReason,
    content: response?.content,
    output,
  };
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server. Get one at https://aistudio.google.com/apikey",
    );
  }
  return new GoogleGenAI({ apiKey });
}

export function getModel(): string {
  const model = process.env.GEMINI_MODEL?.trim();
  if (!model) {
    throw new Error(
      "GEMINI_MODEL is not configured on the server. Set it in .env (see .env.example).",
    );
  }
  return model;
}

function isRateLimited(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota/i.test(text);
}

/** callLlm with exponential backoff on free-tier 429 / quota errors. */
export async function callLlm(request: LlmRequest): Promise<LlmResponse> {
  const delays = [5000, 15000, 30000];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await callLlmOnce(request);
    } catch (error) {
      if (attempt >= delays.length || !isRateLimited(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

async function callLlmOnce(request: LlmRequest): Promise<LlmResponse> {
  const ai = getClient();
  const model = getModel();

  const systemMessage = request.messages.find((m) => m.role === "system");
  const userMessages = request.messages.filter((m) => m.role !== "system");
  const contents = userMessages.map((m) => m.content).join("\n\n");

  try {
    const useJson =
      request.responseFormat === "json_object" || request.responseJsonSchema;

    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: systemMessage?.content,
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxOutputTokens ?? 16384,
        ...(useJson ? { responseMimeType: "application/json" } : {}),
        ...(request.responseJsonSchema
          ? { responseJsonSchema: request.responseJsonSchema }
          : {}),
      },
    });

    const content = response.text;
    if (!content) {
      throw new Error("Google AI Studio returned an empty response");
    }

    const usage = response.usageMetadata;

    return {
      content,
      model,
      finishReason: response.candidates?.[0]?.finishReason,
      usage: usage
        ? {
            prompt_tokens: usage.promptTokenCount ?? 0,
            completion_tokens: usage.candidatesTokenCount ?? 0,
            total_tokens: usage.totalTokenCount ?? 0,
          }
        : undefined,
    };
  } catch (error) {
    console.error(`[callLlm] Model "${model}" request failed:`, error);
    throw error;
  }
}

export function extractJsonFromResponse(raw: string): unknown {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    throw new Error("Model returned an empty response");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (match?.[1]) {
      return JSON.parse(match[1].trim());
    }
    throw new Error("Response is not valid JSON");
  }
}
