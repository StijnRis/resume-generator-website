"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function InfoTip({ text }: { text: string }) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, above: false });

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = 180;
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    setCoords({
      top: above ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(
        Math.max(rect.left + rect.width / 2, 140),
        window.innerWidth - 140,
      ),
      above,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  if (!text.trim()) return null;

  return (
    <>
      <span
        ref={triggerRef}
        className="relative inline-flex shrink-0 align-middle"
        onClick={(event) => event.stopPropagation()}
        onMouseEnter={() => {
          updatePosition();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
      >
        <span
          tabIndex={0}
          aria-label={text}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-zinc-400 text-[10px] font-semibold leading-none text-zinc-500 cursor-help hover:border-zinc-600 hover:text-zinc-700"
        >
          i
        </span>
      </span>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none w-72 whitespace-pre-wrap rounded bg-zinc-900 px-2 py-1.5 text-left text-xs font-normal normal-case tracking-normal text-zinc-100 shadow-lg"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              transform: coords.above
                ? "translate(-50%, -100%)"
                : "translateX(-50%)",
              zIndex: 2147483647,
            }}
          >
            {text}
          </span>,
          document.body,
        )}
    </>
  );
}
