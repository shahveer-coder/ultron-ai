"use client";

import React from "react";

export type VoiceVisualizerMode = "idle" | "speaking" | "listening" | "wake";

interface VoiceVisualizerProps {
  mode: VoiceVisualizerMode;
  /** 16 normalized frequency/energy bars (0..1) */
  bars: number[];
  transcriptPreview?: string | null;
}

const MODE_LABELS: Record<VoiceVisualizerMode, string> = {
  idle: "AUDIO IDLE",
  speaking: "TTS OUTPUT",
  listening: "MIC CAPTURE",
  wake: "WAKE STANDBY",
};

export function VoiceVisualizer({
  mode,
  bars,
  transcriptPreview,
}: VoiceVisualizerProps) {
  const safeBars = bars.length === 16 ? bars : Array.from({ length: 16 }, () => 0.08);

  return (
    <div className="rounded-xl border border-red-500/20 bg-black/55 p-3">
      <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-wider uppercase">
        <span className="text-zinc-400">Voice Waveform</span>
        <span
          className={
            mode === "speaking" || mode === "listening"
              ? "text-red-400"
              : mode === "wake"
                ? "text-emerald-400"
                : "text-zinc-500"
          }
        >
          {MODE_LABELS[mode]}
        </span>
      </div>

      <div
        className="flex h-10 items-end justify-between gap-1 px-1"
        aria-label={`Voice visualizer: ${MODE_LABELS[mode]}`}
      >
        {safeBars.map((val, idx) => {
          const clamped = Math.max(0.08, Math.min(1, val));
          const heightPct = Math.round(clamped * 100);
          const isActive = mode === "speaking" || mode === "listening";
          return (
            <span
              key={idx}
              className={`w-full rounded-full transition-all duration-75 ${
                isActive
                  ? "bg-gradient-to-t from-red-700 via-red-500 to-rose-300 shadow-[0_0_8px_rgba(255,30,56,0.55)]"
                  : mode === "wake"
                    ? "bg-red-500/35"
                    : "bg-zinc-800"
              }`}
              style={{ height: `${heightPct}%` }}
            />
          );
        })}
      </div>

      {transcriptPreview && (
        <p className="mt-2 truncate font-mono text-[11px] text-red-200/90">
          &ldquo;{transcriptPreview}&rdquo;
        </p>
      )}
    </div>
  );
}
