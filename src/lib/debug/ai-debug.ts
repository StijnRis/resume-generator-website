import type { DebugLogEntry } from "@/lib/types";

export interface AiDebugFields {
  systemPrompt?: string;
  userPrompt?: string;
  model?: string;
  temperature?: number;
  responseMimeType?: string;
  responseJsonSchema?: unknown;
  usage?: DebugLogEntry["usage"];
}

/** Copy only the model round-trip out of an HTTP body. Never the app payload. */
export function aiDebugFromHttpBody(data: Record<string, unknown>): {
  modelOutput: unknown | null;
  fields: AiDebugFields;
  finishReason?: string;
} {
  const debug = data.debug;
  if (!debug || typeof debug !== "object" || Array.isArray(debug)) {
    return { modelOutput: parseRawModelText(data.raw), fields: {} };
  }

  const record = debug as Record<string, unknown>;
  const fields: AiDebugFields = {
    systemPrompt:
      typeof record.systemPrompt === "string" ? record.systemPrompt : undefined,
    userPrompt:
      typeof record.userPrompt === "string" ? record.userPrompt : undefined,
    model: typeof record.model === "string" ? record.model : undefined,
    temperature:
      typeof record.temperature === "number" ? record.temperature : undefined,
    responseMimeType:
      typeof record.responseMimeType === "string"
        ? record.responseMimeType
        : undefined,
    responseJsonSchema:
      record.responseJsonSchema !== undefined
        ? record.responseJsonSchema
        : undefined,
    usage:
      record.usage && typeof record.usage === "object"
        ? (record.usage as DebugLogEntry["usage"])
        : undefined,
  };

  const finishReason =
    typeof record.finishReason === "string" ? record.finishReason : undefined;

  const modelOutput =
    record.output !== undefined
      ? record.output
      : typeof record.content === "string"
        ? parseRawModelText(record.content)
        : parseRawModelText(data.raw);

  return { modelOutput, fields, finishReason };
}

function parseRawModelText(value: unknown): unknown | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
