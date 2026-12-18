"use client";

import React from "react";

export type CoreState = "idle" | "thinking" | "speaking" | "listening" | "error";

interface UltronCoreProps {
  state: CoreState;
  /** Audio amplitude 0..1 used to modulate the core pulse (connected in Phase 2). */
  pulseLevel?: number;
  compact?: boolean;
}

const STATE_LABELS: Record<CoreState, string> = {
  idle: "CORE STANDBY",
  thinking: "NEURAL SYNTHESIS",
  speaking: "VOCALIZING",
  listening: "AUDIO CAPTURE",
  error: "SYSTEM ALERT",
};

export function UltronCore({
  state,
  pulseLevel = 0,
  compact = false,
}: UltronCoreProps) {
  const clampedPulse = Math.max(0, Math.min(1, pulseLevel));
  const dynamicScale =
    state === "speaking"
      ? 1 + clampedPulse * 0.22
      : state === "thinking"
        ? 1.06
        : 1;

  const ringSpeedClass =
    state === "thinking" || state === "speaking"
      ? "[animation-duration:6s]"
      : "";

  const glowIntensity =
    state === "speaking"
      ? 0.75 + clampedPulse * 0.25
      : state === "thinking"
        ? 0.7
        : state === "error"
          ? 0.85
          : 0.45;

  const sizeClass = compact ? "h-16 w-16" : "h-36 w-36 xl:h-44 xl:w-44";

  return (
    <div
      className={`flex ${compact ? "flex-row items-center gap-3" : "flex-col items-center gap-4"}`}
    >
      <div
        className={`relative flex items-center justify-center ${sizeClass}`}
        aria-label={`Ultron AI Core status: ${STATE_LABELS[state]}`}
      >
        {/* Ambient radial glow */}
        <div
          className="pointer-events-none absolute inset-0 rounded-full transition-all duration-300"
          style={{
            background: `radial-gradient(circle, rgba(255,30,56,${glowIntensity * 0.55}) 0%, rgba(220,38,38,${glowIntensity * 0.2}) 45%, transparent 72%)`,
            transform: `scale(${dynamicScale * 1.15})`,
          }}
        />

        {/* Outer rotating segmented ring */}
        <svg
          viewBox="0 0 200 200"
          className={`absolute inset-0 h-full w-full animate-spin-slow ${ringSpeedClass}`}
        >
          <circle
            cx="100"
            cy="100"
            r="92"
            fill="none"
            stroke="rgba(255, 30, 56, 0.35)"
            strokeWidth="1.5"
            strokeDasharray="18 10 4 10"
          />
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="rgba(255, 80, 96, 0.22)"
            strokeWidth="1"
            strokeDasharray="40 24"
          />
        </svg>

        {/* Counter-rotating inner tactical ring */}
        <svg
          viewBox="0 0 200 200"
          className={`absolute inset-0 h-full w-full animate-spin-reverse ${ringSpeedClass}`}
        >
          <circle
            cx="100"
            cy="100"
            r="68"
            fill="none"
            stroke="rgba(255, 30, 56, 0.55)"
            strokeWidth="2"
            strokeDasharray="8 12 28 12"
          />
          <circle
            cx="100"
            cy="100"
            r="56"
            fill="none"
            stroke="rgba(254, 202, 202, 0.25)"
            strokeWidth="1"
            strokeDasharray="2 8"
          />
        </svg>

        {/* Central glowing reactor orb */}
        <div
          className={`relative flex items-center justify-center rounded-full border border-red-400/60 shadow-[0_0_35px_rgba(255,30,56,0.75)] transition-transform duration-150 ${
            state === "thinking" || state === "speaking"
              ? "animate-core-fast"
              : "animate-core-breathe"
          } ${compact ? "h-8 w-8" : "h-20 w-20 xl:h-24 xl:w-24"}`}
          style={{
            transform: `scale(${dynamicScale})`,
            background:
              "radial-gradient(circle at 38% 35%, #ff8fa3 0%, #ff1e38 38%, #7f1d1d 78%, #2a0408 100%)",
          }}
        >
          <div
            className={`rounded-full bg-red-100/80 blur-[1px] ${
              compact ? "h-2 w-2" : "h-6 w-6"
            }`}
          />
        </div>
      </div>

      {/* Telemetry label */}
      <div className={compact ? "text-left" : "text-center"}>
        <div className="flex items-center justify-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              state === "error"
                ? "bg-amber-400 shadow-[0_0_10px_#fbbf24]"
                : state === "thinking" || state === "speaking"
                  ? "animate-ping bg-red-400"
                  : "bg-red-500 shadow-[0_0_10px_#ef4444]"
            }`}
          />
          <span
            className="text-xs font-semibold tracking-[0.22em] text-red-400 uppercase"
            style={{ fontFamily: "var(--font-orbitron)" }}
          >
            {STATE_LABELS[state]}
          </span>
        </div>
        {!compact && (
          <p className="mt-1 font-mono text-[11px] tracking-wider text-zinc-400">
            NEURAL CORE // GEMINI LINK
          </p>
        )}
      </div>
    </div>
  );
}
