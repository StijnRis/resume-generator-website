"use client";

import { useEffect, useRef, useState } from "react";
import { JsonView, darkStyles } from "react-json-view-lite";
import "react-json-view-lite/dist/index.css";

import { useDebug } from "@/lib/debug/context";

function parseJsonIfPossible(value: unknown): unknown | null {
  if (value != null && typeof value === "object") return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

function formatPayloadSize(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : value == null
        ? ""
        : JSON.stringify(value);
  const bytes = new TextEncoder().encode(text).length;
  const chars = text.length;
  if (bytes < 1024) {
    return `${chars.toLocaleString()} chars · ${bytes} B`;
  }
  return `${chars.toLocaleString()} chars · ${(bytes / 1024).toFixed(1)} KB`;
}

function JsonPreview({ value }: { value: unknown }) {
  const parsed = parseJsonIfPossible(value);
  if (parsed == null) {
    return (
      <pre className="overflow-x-auto rounded bg-zinc-950 p-2 text-zinc-300 max-h-[50vh] whitespace-pre-wrap">
        {value == null
          ? "null"
          : typeof value === "string"
            ? value
            : JSON.stringify(value, null, 2)}
      </pre>
    );
  }

  return (
    <div className="overflow-auto rounded bg-zinc-950 p-2 max-h-[50vh] text-[11px] json-debug-tree">
      <JsonView
        data={parsed as Object}
        shouldExpandNode={(level) => level < 1}
        clickToExpandNode
        style={darkStyles}
      />
    </div>
  );
}

function statusLabel(status: string, error?: string) {
  switch (status) {
    case "pending":
      return "running";
    case "error":
      return error ? "error" : "error";
    default:
      return "ok";
  }
}

function statusColor(status: string) {
  switch (status) {
    case "pending":
      return "text-amber-400";
    case "error":
      return "text-red-400";
    default:
      return "text-emerald-400";
  }
}

function CopyAllButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        } catch {
          // ignore clipboard failures
        }
      }}
      className="text-[10px] text-zinc-400 hover:text-zinc-200 underline-offset-2 hover:underline"
    >
      {copied ? "Copied" : "Copy all"}
    </button>
  );
}

export function DebugPanel() {
  const { logs, clearLogs } = useDebug();
  const [open, setOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pendingCount = logs.filter((log) => log.status === "pending").length;

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [logs, open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (toggleRef.current?.contains(target)) return;
      setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  return (
    <>
      {open && <div className="fixed inset-0 z-40" aria-hidden="true" />}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
        {open && (
          <div
            ref={panelRef}
            className="w-[min(96vw,920px)] max-h-[85vh] overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-2">
              <span className="text-sm font-medium text-zinc-200">
                AI Debug Log ({logs.length}
                {pendingCount > 0 ? `, ${pendingCount} running` : ""})
              </span>
              <button
                type="button"
                onClick={clearLogs}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Clear
              </button>
            </div>
            <div
              ref={scrollRef}
              className="overflow-y-auto max-h-[calc(85vh-40px)] p-2 space-y-2"
            >
              {logs.length === 0 && (
                <p className="text-xs text-zinc-500 p-2">No requests yet.</p>
              )}
              {logs.map((log) => {
                const isExpanded = expandedId === log.id;
                const isPending = log.status === "pending";

                return (
                  <div
                    key={log.id}
                    className={`rounded border text-xs ${
                      isPending
                        ? "border-amber-600/50 bg-zinc-800 animate-pulse"
                        : "border-zinc-700 bg-zinc-800"
                    }`}
                  >
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-zinc-750"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : log.id)
                      }
                    >
                      <span className="text-zinc-300 truncate flex items-center gap-2">
                        {isPending && (
                          <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-ping" />
                        )}
                        {log.endpoint.replace("/api/", "")}
                      </span>
                      <span className={statusColor(log.status)}>
                        {statusLabel(log.status, log.error)}
                      </span>
                    </button>
                    {isExpanded && (
                      <div className="border-t border-zinc-700 p-3 space-y-2">
                        <p className="text-zinc-500">{log.timestamp}</p>

                        {log.events.length > 0 && (
                          <div>
                            <p className="text-zinc-400 mb-1">Timeline:</p>
                            <ul className="space-y-1">
                              {log.events.map((event, index) => (
                                <li
                                  key={`${event.timestamp}-${index}`}
                                  className="text-zinc-300 flex gap-2"
                                >
                                  <span className="text-zinc-500 shrink-0">
                                    {new Date(event.timestamp).toLocaleTimeString()}
                                  </span>
                                  <span>{event.message}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {log.error && (
                          <p className="text-red-400">{log.error}</p>
                        )}
                        {(log.model ||
                          log.temperature != null ||
                          log.responseMimeType ||
                          log.usage) && (
                          <div className="rounded bg-zinc-950 px-2 py-1.5 text-zinc-300 space-y-0.5">
                            {log.model && (
                              <p>
                                <span className="text-zinc-500">Model </span>
                                {log.model}
                              </p>
                            )}
                            {log.temperature != null && (
                              <p>
                                <span className="text-zinc-500">
                                  Temperature{" "}
                                </span>
                                {log.temperature}
                              </p>
                            )}
                            {log.responseMimeType && (
                              <p>
                                <span className="text-zinc-500">
                                  Response MIME{" "}
                                </span>
                                {log.responseMimeType}
                              </p>
                            )}
                            {log.usage && (
                              <p>
                                <span className="text-zinc-500">Tokens </span>
                                {log.usage.prompt_tokens} in /{" "}
                                {log.usage.completion_tokens} out
                                {log.usage.total_tokens
                                  ? ` (${log.usage.total_tokens} total)`
                                  : ""}
                              </p>
                            )}
                          </div>
                        )}
                        {log.responseJsonSchema != null && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <p className="text-zinc-400">
                                Output schema{" "}
                                <span className="text-zinc-500">
                                  ({formatPayloadSize(log.responseJsonSchema)})
                                </span>
                              </p>
                              <CopyAllButton
                                text={JSON.stringify(
                                  log.responseJsonSchema,
                                  null,
                                  2,
                                )}
                              />
                            </div>
                            <JsonPreview value={log.responseJsonSchema} />
                          </div>
                        )}
                        {log.systemPrompt && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <p className="text-zinc-400">
                                System prompt{" "}
                                <span className="text-zinc-500">
                                  ({formatPayloadSize(log.systemPrompt)})
                                </span>
                              </p>
                              <CopyAllButton text={log.systemPrompt} />
                            </div>
                            <pre className="overflow-x-auto rounded bg-zinc-950 p-2 text-zinc-300 max-h-56 whitespace-pre-wrap">
                              {log.systemPrompt}
                            </pre>
                          </div>
                        )}
                        {log.userPrompt && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <p className="text-zinc-400">
                                User message{" "}
                                <span className="text-zinc-500">
                                  ({formatPayloadSize(log.userPrompt)})
                                </span>
                              </p>
                              <CopyAllButton text={log.userPrompt} />
                            </div>
                            <JsonPreview value={log.userPrompt} />
                          </div>
                        )}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <p className="text-zinc-400">
                              Model output{" "}
                              <span className="text-zinc-500">
                                (
                                {log.response != null
                                  ? formatPayloadSize(log.response)
                                  : isPending
                                    ? "…"
                                    : "none"}
                                )
                              </span>
                            </p>
                            {log.response != null && (
                              <CopyAllButton
                                text={
                                  typeof log.response === "string"
                                    ? log.response
                                    : JSON.stringify(log.response, null, 2)
                                }
                              />
                            )}
                          </div>
                          <JsonPreview
                            value={
                              log.response != null
                                ? log.response
                                : isPending
                                  ? "Waiting..."
                                  : "No model output for this call."
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen(!open)}
          className="rounded-full bg-zinc-800 border border-zinc-600 px-4 py-2 text-sm text-zinc-200 shadow-lg hover:bg-zinc-700 transition-colors flex items-center gap-2"
        >
          {pendingCount > 0 && (
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-ping" />
          )}
          {open ? "Hide" : "Show"} AI Debug
        </button>
      </div>
    </>
  );
}
