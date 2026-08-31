"use client";

import { useEffect, useRef, useState } from "react";

import { InfoTip } from "@/components/InfoTip";

interface ScoreSliderProps {
  label: string;
  value: number;
  reason?: string;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  compact?: boolean;
  /** Compact vertical stack for right-side item controls. */
  side?: boolean;
  meta?: string;
  valueLabel?: string;
  /** When true, only call onChange when the slider is released. */
  commitOnRelease?: boolean;
}

export function ScoreSlider({
  label,
  value,
  reason,
  onChange,
  min = 0,
  max = 5,
  compact = false,
  side = false,
  meta,
  valueLabel,
  commitOnRelease = false,
}: ScoreSliderProps) {
  const [draftValue, setDraftValue] = useState(value);
  const draftRef = useRef(value);
  const displayValue = commitOnRelease ? draftValue : value;

  useEffect(() => {
    draftRef.current = value;
    setDraftValue(value);
  }, [value]);

  const commit = (nextValue: number) => {
    if (nextValue !== value) onChange(nextValue);
  };

  const handleChange = (nextValue: number) => {
    draftRef.current = nextValue;
    if (commitOnRelease) {
      setDraftValue(nextValue);
      return;
    }
    onChange(nextValue);
  };

  const handleRelease = () => {
    if (commitOnRelease) commit(draftRef.current);
  };

  const displayLabel = valueLabel ?? `${displayValue}/${max}`;

  const scoreEl = (
    <span className="inline-flex items-center gap-1 shrink-0">
      <span className="text-sm font-semibold text-blue-600">{displayLabel}</span>
      {reason ? <InfoTip text={reason} /> : null}
    </span>
  );

  const rangeInput = (
    <input
      type="range"
      min={min}
      max={max}
      step={1}
      value={displayValue}
      onChange={(e) => handleChange(parseInt(e.target.value, 10))}
      onMouseUp={handleRelease}
      onTouchEnd={handleRelease}
      onPointerUp={handleRelease}
      onKeyUp={handleRelease}
      className={
        side || !compact
          ? "w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-zinc-200 accent-blue-600"
          : "w-20 h-1.5 rounded-lg appearance-none cursor-pointer bg-zinc-200 accent-blue-600 shrink-0"
      }
    />
  );

  if (side) {
    return (
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-zinc-600">{label}</span>
          {scoreEl}
        </div>
        {rangeInput}
      </div>
    );
  }

  if (compact) {
    return (
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-sm font-medium text-zinc-800 truncate">
                {label}
              </span>
              {meta && (
                <span className="text-xs text-zinc-500 shrink-0 whitespace-nowrap">
                  {meta}
                </span>
              )}
            </div>
          </div>
          {scoreEl}
          {rangeInput}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-zinc-700">{label}</span>
        {scoreEl}
      </div>
      {rangeInput}
    </div>
  );
}
