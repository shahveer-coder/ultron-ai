"use client";

import React from "react";
import {
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";

interface VoiceControlsProps {
  ttsConfigured: boolean;
  speechSupported: boolean;
  isPlaying: boolean;
  isPaused: boolean;
  isSynthesizing: boolean;
  hasLastReply: boolean;
  autoSpeak: boolean;
  muted: boolean;
  isListeningPtt: boolean;
  wakeEnabled: boolean;
  voiceError: string | null;
  onToggleAutoSpeak: () => void;
  onToggleMute: () => void;
  onPlayPause: () => void;
  onStopPlayback: () => void;
  onStartPtt: () => void;
  onStopPtt: () => void;
  onToggleWake: () => void;
}

export function VoiceControls({
  ttsConfigured,
  speechSupported,
  isPlaying,
  isPaused,
  isSynthesizing,
  hasLastReply,
  autoSpeak,
  muted,
  isListeningPtt,
  wakeEnabled,
  voiceError,
  onToggleAutoSpeak,
  onToggleMute,
  onPlayPause,
  onStopPlayback,
  onStartPtt,
  onStopPtt,
  onToggleWake,
}: VoiceControlsProps) {
  return (
    <div className="space-y-2.5 rounded-xl border border-red-500/20 bg-black/50 p-3">
      {/* Playback Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!ttsConfigured || (!isPlaying && !isPaused && !hasLastReply) || isSynthesizing}
            onClick={onPlayPause}
            aria-label={isPlaying ? "Pause speech" : "Play speech"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-200 transition hover:border-red-500/45 disabled:opacity-40"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5 text-red-400" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 text-red-400" />
                <span>{isPaused ? "Resume" : isSynthesizing ? "Loading" : "Speak"}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!isPlaying && !isPaused}
            onClick={onStopPlayback}
            aria-label="Stop speech"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:border-red-500/45 disabled:opacity-40"
          >
            <Square className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? "Unmute voice" : "Mute voice"}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
              muted
                ? "border-amber-500/40 bg-amber-950/30 text-amber-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-red-500/45"
            }`}
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-red-400" />
            )}
          </button>
        </div>

        <button
          type="button"
          disabled={!ttsConfigured}
          onClick={onToggleAutoSpeak}
          className={`rounded-lg border px-2 py-1 font-mono text-[10px] uppercase transition disabled:opacity-40 ${
            autoSpeak
              ? "border-red-500/45 bg-red-500/15 text-red-300"
              : "border-zinc-800 bg-zinc-900 text-zinc-400"
          }`}
        >
          Auto TTS: {autoSpeak ? "ON" : "OFF"}
        </button>
      </div>

      {/* Push-to-Talk & Wake Phrase Row */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!speechSupported}
          onPointerDown={onStartPtt}
          onPointerUp={onStopPtt}
          onPointerCancel={onStopPtt}
          onPointerLeave={() => {
            if (isListeningPtt) onStopPtt();
          }}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium select-none transition disabled:cursor-not-allowed disabled:opacity-40 ${
            isListeningPtt
              ? "border-red-400 bg-red-600 text-white shadow-[0_0_16px_rgba(255,30,56,0.65)]"
              : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-red-500/45"
          }`}
        >
          {speechSupported ? (
            <Mic className="h-3.5 w-3.5" />
          ) : (
            <MicOff className="h-3.5 w-3.5" />
          )}
          <span>{isListeningPtt ? "Listening..." : "Hold to Talk"}</span>
        </button>

        <button
          type="button"
          disabled={!speechSupported}
          onClick={onToggleWake}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
            wakeEnabled
              ? "border-emerald-500/45 bg-emerald-950/35 text-emerald-300"
              : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-red-500/45"
          }`}
        >
          <Radio className="h-3.5 w-3.5" />
          <span>{wakeEnabled ? '"Hey Ultron" ON' : '"Hey Ultron"'}</span>
        </button>
      </div>

      {!speechSupported && (
        <p className="font-mono text-[10px] text-zinc-500">
          Speech recognition requires Chrome/Edge (Web Speech API).
        </p>
      )}

      {!ttsConfigured && (
        <p className="font-mono text-[10px] text-amber-300/80">
          Set ELEVENLABS_KEY &amp; VOICE_ID on the server to enable voice output.
        </p>
      )}

      {voiceError && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
          {voiceError}
        </p>
      )}
    </div>
  );
}
