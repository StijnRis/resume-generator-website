/**
 * "Last deployed 2026-11-29 16:40:12 UTC · 312ed40" from build-time values.
 * Pass an IANA `timeZone` to render in local time; defaults to UTC.
 */
export function formatBuildInfo(
  builtAt: string | undefined,
  commit?: string,
  timeZone: string = "UTC",
): string {
  const date = builtAt ? new Date(builtAt) : null;
  if (!date || Number.isNaN(date.getTime())) return "Last deployed unknown";
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const stamp = `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} ${get("timeZoneName")}`;
  const short = commit?.trim().slice(0, 7);
  return `Last deployed ${stamp}${short ? ` · ${short}` : ""}`;
}
