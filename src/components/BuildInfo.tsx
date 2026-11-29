"use client";

import { useEffect, useState } from "react";

import { formatBuildInfo } from "@/lib/build-info";

const BUILT_AT = process.env.NEXT_PUBLIC_BUILT_AT;
const COMMIT = process.env.NEXT_PUBLIC_COMMIT_SHA;

/** Deploy time; UTC on first render, then the viewer's local time zone. */
export function BuildInfo() {
  const [text, setText] = useState(() => formatBuildInfo(BUILT_AT, COMMIT));

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setText(formatBuildInfo(BUILT_AT, COMMIT, zone));
  }, []);

  return <span className="text-xs text-zinc-500">{text}</span>;
}
