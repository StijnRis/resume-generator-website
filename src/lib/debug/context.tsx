"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { v4 as uuidv4 } from "uuid";

import type { DebugLogEntry } from "@/lib/types";

interface StartLogEntry {
  endpoint: string;
  systemPrompt?: string;
  userPrompt?: string;
  model?: string;
  temperature?: number;
  responseMimeType?: string;
  responseJsonSchema?: unknown;
}

interface UpdateLogEntry {
  response?: unknown | null;
  error?: string;
  status?: DebugLogEntry["status"];
  event?: string;
  systemPrompt?: string;
  userPrompt?: string;
  model?: string;
  temperature?: number;
  responseMimeType?: string;
  responseJsonSchema?: unknown;
  usage?: DebugLogEntry["usage"];
}

interface DebugContextValue {
  logs: DebugLogEntry[];
  startLog: (entry: StartLogEntry) => string;
  updateLog: (id: string, update: UpdateLogEntry) => void;
  addLog: (entry: Omit<DebugLogEntry, "id" | "timestamp" | "status" | "events"> & {
    status?: DebugLogEntry["status"];
    events?: DebugLogEntry["events"];
  }) => void;
  clearLogs: () => void;
}

const DebugContext = createContext<DebugContextValue | null>(null);

function createLogEntry(
  entry: StartLogEntry & {
    status?: DebugLogEntry["status"];
    response?: unknown | null;
    error?: string;
    events?: DebugLogEntry["events"];
  },
  id?: string,
): DebugLogEntry {
  return {
    id: id ?? uuidv4(),
    timestamp: new Date().toISOString(),
    endpoint: entry.endpoint,
    response: entry.response ?? null,
    error: entry.error,
    status: entry.status ?? "success",
    events: entry.events ?? [],
    systemPrompt: entry.systemPrompt,
    userPrompt: entry.userPrompt,
    model: entry.model,
    temperature: entry.temperature,
    responseMimeType: entry.responseMimeType,
    responseJsonSchema: entry.responseJsonSchema,
  };
}

export function DebugProvider({ children }: { children: ReactNode }) {
  const [logs, setLogs] = useState<DebugLogEntry[]>([]);

  const startLog = useCallback((entry: StartLogEntry): string => {
    const id = uuidv4();
    const log = createLogEntry(
      {
        ...entry,
        status: "pending",
        events: [{ timestamp: new Date().toISOString(), message: "Request sent" }],
      },
      id,
    );

    setLogs((prev) => [log, ...prev]);
    return id;
  }, []);

  const updateLog = useCallback((id: string, update: UpdateLogEntry) => {
    setLogs((prev) =>
      prev.map((log) => {
        if (log.id !== id) return log;

        const events = update.event
          ? [
              ...log.events,
              { timestamp: new Date().toISOString(), message: update.event },
            ]
          : log.events;

        return {
          ...log,
          response: update.response !== undefined ? update.response : log.response,
          error: update.error !== undefined ? update.error : log.error,
          status: update.status ?? log.status,
          systemPrompt: update.systemPrompt ?? log.systemPrompt,
          userPrompt: update.userPrompt ?? log.userPrompt,
          model: update.model ?? log.model,
          temperature: update.temperature ?? log.temperature,
          responseMimeType: update.responseMimeType ?? log.responseMimeType,
          responseJsonSchema:
            update.responseJsonSchema !== undefined
              ? update.responseJsonSchema
              : log.responseJsonSchema,
          usage: update.usage ?? log.usage,
          events,
        };
      }),
    );
  }, []);

  const addLog = useCallback(
    (
      entry: Omit<DebugLogEntry, "id" | "timestamp" | "status" | "events"> & {
        status?: DebugLogEntry["status"];
        events?: DebugLogEntry["events"];
      },
    ) => {
      setLogs((prev) => [createLogEntry(entry), ...prev]);
    },
    [],
  );

  const clearLogs = useCallback(() => setLogs([]), []);

  const value = useMemo(
    () => ({ logs, startLog, updateLog, addLog, clearLogs }),
    [logs, startLog, updateLog, addLog, clearLogs],
  );

  return (
    <DebugContext.Provider value={value}>{children}</DebugContext.Provider>
  );
}

export function useDebug() {
  const ctx = useContext(DebugContext);
  if (!ctx) throw new Error("useDebug must be used within DebugProvider");
  return ctx;
}

export async function apiCall<T>(
  endpoint: string,
  body: unknown,
  debug: Pick<DebugContextValue, "startLog" | "updateLog">,
  options?: { systemPrompt?: string; userPrompt?: string },
): Promise<T> {
  const logId = debug.startLog({
    endpoint,
    systemPrompt: options?.systemPrompt,
    userPrompt: options?.userPrompt,
  });
  let handled = false;

  try {
    debug.updateLog(logId, { event: "Waiting for server response..." });

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    debug.updateLog(logId, {
      event: `Received HTTP ${response.status}`,
    });

    let data: Record<string, unknown> = {};
    const responseText = await response.text();

    try {
      data = responseText ? (JSON.parse(responseText) as Record<string, unknown>) : {};
    } catch {
      console.error(`[apiCall] ${endpoint} returned non-JSON response (${response.status}):`, responseText);
      handled = true;
      debug.updateLog(logId, {
        status: "error",
        error: `Server returned invalid JSON (${response.status})`,
        response: null,
        event: "Failed to parse response JSON",
      });
      throw new Error(`Server returned invalid JSON (${response.status})`);
    }

    const ai = aiDebugFromHttpBody(data);

    if (!response.ok) {
      const errorMessage =
        typeof data.error === "string" ? data.error : "Request failed";
      console.error(`[apiCall] ${endpoint} failed (${response.status}):`, {
        error: errorMessage,
        response: data,
      });

      handled = true;
      debug.updateLog(logId, {
        status: "error",
        response: ai.modelOutput,
        error: errorMessage,
        event: `Request failed: ${errorMessage}`,
        ...ai.fields,
      });

      throw new Error(errorMessage);
    }

    debug.updateLog(logId, {
      status: "success",
      response: ai.modelOutput,
      event: "Request completed successfully",
      ...ai.fields,
    });

    return data as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error(`[apiCall] ${endpoint} error:`, error);

    if (!handled) {
      debug.updateLog(logId, {
        status: "error",
        error: message,
        event: `Error: ${message}`,
      });
    }

    throw error;
  }
}

/** Copy only the model round-trip out of an HTTP body. Never the app payload. */
function aiDebugFromHttpBody(data: Record<string, unknown>): {
  modelOutput: unknown | null;
  fields: UpdateLogEntry;
} {
  const debug = data.debug;
  if (!debug || typeof debug !== "object" || Array.isArray(debug)) {
    return { modelOutput: parseRawModelText(data.raw), fields: {} };
  }

  const record = debug as Record<string, unknown>;
  const fields: UpdateLogEntry = {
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

  const modelOutput =
    record.output !== undefined
      ? record.output
      : typeof record.content === "string"
        ? parseRawModelText(record.content)
        : parseRawModelText(data.raw);

  return { modelOutput, fields };
}

function parseRawModelText(value: unknown): unknown | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
