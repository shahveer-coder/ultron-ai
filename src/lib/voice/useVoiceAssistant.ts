"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  extractWakePhraseCommand,
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  type BrowserSpeechRecognition,
} from "@/lib/voice/speechSupport";
import type { VoiceVisualizerMode } from "@/components/VoiceVisualizer";

const BAR_COUNT = 16;
const IDLE_BARS: number[] = Array.from({ length: BAR_COUNT }, () => 0.08);

interface UseVoiceAssistantOptions {
  /** True when the server reports ELEVENLABS_KEY + VOICE_ID are configured. */
  ttsConfigured: boolean;
  /** Called with a recognized operator command (push-to-talk or wake phrase). */
  onCommand: (text: string) => void;
}

export interface VoiceAssistant {
  speechSupported: boolean;
  autoSpeak: boolean;
  muted: boolean;
  isPlaying: boolean;
  isPaused: boolean;
  isSynthesizing: boolean;
  isListeningPtt: boolean;
  wakeEnabled: boolean;
  voiceError: string | null;
  transcriptPreview: string | null;
  bars: number[];
  mode: VoiceVisualizerMode;
  toggleAutoSpeak: () => void;
  toggleMute: () => void;
  playPause: (fallbackText?: string) => void;
  stopPlayback: () => void;
  startPtt: () => void;
  stopPtt: () => void;
  toggleWake: () => void;
  speak: (text: string) => Promise<void>;
}

export function useVoiceAssistant({
  ttsConfigured,
  onCommand,
}: UseVoiceAssistantOptions): VoiceAssistant {
  const [speechSupported, setSpeechSupported] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isListeningPtt, setIsListeningPtt] = useState(false);
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [transcriptPreview, setTranscriptPreview] = useState<string | null>(null);
  const [bars, setBars] = useState<number[]>(IDLE_BARS);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const lastTextRef = useRef<string | null>(null);
  const pttRef = useRef<BrowserSpeechRecognition | null>(null);
  const wakeRef = useRef<BrowserSpeechRecognition | null>(null);
  const wakeEnabledRef = useRef(false);
  const wakeArmedRef = useRef(false);
  const suppressWakeRestartRef = useRef(false);
  const onCommandRef = useRef(onCommand);

  onCommandRef.current = onCommand;

  useEffect(() => {
    setSpeechSupported(isSpeechRecognitionSupported());
  }, []);

  const releaseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.onplay = null;
      audio.onpause = null;
      audio.onended = null;
      audio.onerror = null;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsPlaying(false);
    setIsPaused(false);
  }, []);

  const resumeWakeAfterAudio = useCallback(() => {
    suppressWakeRestartRef.current = false;
    if (!wakeEnabledRef.current) return;
    try {
      wakeRef.current?.start();
    } catch {
      // Recognition is already running.
    }
  }, []);

  const stopPlayback = useCallback(() => {
    releaseAudio();
    resumeWakeAfterAudio();
  }, [releaseAudio, resumeWakeAfterAudio]);

  const speak = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !ttsConfigured) return;

      releaseAudio();
      setVoiceError(null);
      setIsSynthesizing(true);

      // Avoid the microphone transcribing ULTRON's own voice output.
      suppressWakeRestartRef.current = true;
      try {
        wakeRef.current?.stop();
      } catch {
        // Recognition may already be stopped; nothing to do.
      }

      try {
        const response = await fetch("/api/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed }),
        });

        if (!response.ok) {
          let message = "Voice synthesis failed.";
          try {
            const payload = (await response.json()) as { error?: string };
            if (payload?.error) message = payload.error;
          } catch {
            // Non-JSON error body; keep the generic message.
          }
          throw new Error(message);
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        lastTextRef.current = trimmed;

        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onplay = () => {
          setIsPlaying(true);
          setIsPaused(false);
        };
        audio.onpause = () => {
          if (!audio.ended) {
            setIsPaused(true);
            setIsPlaying(false);
            resumeWakeAfterAudio();
          }
        };
        audio.onended = () => {
          setIsPlaying(false);
          setIsPaused(false);
          resumeWakeAfterAudio();
        };
        audio.onerror = () => {
          setVoiceError("Audio playback failed on this device.");
          releaseAudio();
        };

        await audio.play();
      } catch (error) {
        setVoiceError(
          error instanceof Error ? error.message : "Voice synthesis failed."
        );
        suppressWakeRestartRef.current = false;
      } finally {
        setIsSynthesizing(false);
      }
    },
    [releaseAudio, resumeWakeAfterAudio, ttsConfigured]
  );

  const playPause = useCallback(
    (fallbackText?: string) => {
      const audio = audioRef.current;
      if (audio && isPlaying) {
        audio.pause();
        return;
      }
      if (audio && isPaused) {
        void audio.play().catch(() => {
          setVoiceError("Audio playback failed on this device.");
        });
        return;
      }

      const text = fallbackText?.trim() || lastTextRef.current;
      if (text) {
        void speak(text);
      } else {
        setVoiceError("No ULTRON reply to speak yet.");
      }
    },
    [isPaused, isPlaying, speak]
  );

  const stopWake = useCallback(() => {
    wakeEnabledRef.current = false;
    wakeArmedRef.current = false;
    setWakeEnabled(false);
    setTranscriptPreview(null);
    try {
      wakeRef.current?.abort();
    } catch {
      // Already stopped.
    }
    wakeRef.current = null;
  }, []);

  const beginWake = useCallback(() => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalText += `${transcript} `;
        } else {
          interimText += transcript;
        }
      }

      if (interimText) {
        setTranscriptPreview(interimText.trim());
      }

      const spoken = finalText.trim();
      if (!spoken) return;

      setTranscriptPreview(null);

      if (wakeArmedRef.current) {
        wakeArmedRef.current = false;
        onCommandRef.current(spoken);
        return;
      }

      const match = extractWakePhraseCommand(spoken);
      if (!match.matched) return;

      if (match.command) {
        onCommandRef.current(match.command);
      } else {
        wakeArmedRef.current = true;
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError(
          "Microphone access denied. Allow the mic to use wake phrase listening."
        );
        stopWake();
      }
    };

    recognition.onend = () => {
      if (suppressWakeRestartRef.current || !wakeEnabledRef.current) return;
      window.setTimeout(() => {
        if (!wakeEnabledRef.current || suppressWakeRestartRef.current) return;
        try {
          recognition.start();
        } catch {
          // Restart will be retried on the next end event.
        }
      }, 300);
    };

    wakeRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setVoiceError("Unable to start wake phrase listening.");
    }
  }, [stopWake]);

  const toggleWake = useCallback(() => {
    if (wakeEnabledRef.current) {
      stopWake();
      return;
    }

    setVoiceError(null);
    wakeEnabledRef.current = true;
    setWakeEnabled(true);
    beginWake();
  }, [beginWake, stopWake]);

  const startPtt = useCallback(() => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;

    stopWake();
    setVoiceError(null);
    try {
      pttRef.current?.abort();
    } catch {
      // Already stopped.
    }

    const recognition = new Ctor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onstart = () => setIsListeningPtt(true);
    recognition.onresult = (event) => {
      let text = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) {
          text += `${result[0]?.transcript ?? ""} `;
        }
      }
      const spoken = text.trim();
      if (spoken) {
        onCommandRef.current(spoken);
      } else {
        setVoiceError("No speech detected. Try holding the button and speaking.");
      }
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError("Microphone access denied. Allow the mic to use voice input.");
      }
    };
    recognition.onend = () => {
      setIsListeningPtt(false);
      pttRef.current = null;
    };

    pttRef.current = recognition;
    try {
      recognition.start();
      setIsListeningPtt(true);
    } catch {
      setVoiceError("Unable to start microphone capture.");
    }
  }, [stopWake]);

  const stopPtt = useCallback(() => {
    try {
      pttRef.current?.stop();
    } catch {
      // Already stopped.
    }
    setIsListeningPtt(false);
  }, []);

  const toggleAutoSpeak = useCallback(() => {
    setAutoSpeak((prev) => !prev);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (next) {
        stopPlayback();
      }
      return next;
    });
  }, [stopPlayback]);

  const mode: VoiceVisualizerMode = isPlaying || isSynthesizing
    ? "speaking"
    : isListeningPtt
      ? "listening"
      : wakeEnabled
        ? "wake"
        : "idle";

  useEffect(() => {
    if (mode === "idle") {
      setBars(IDLE_BARS);
      return;
    }

    const amplify = mode === "wake" ? 0.35 : 0.8;
    const interval = window.setInterval(() => {
      setBars((prev) =>
        prev.map((value) => {
          const target = 0.15 + Math.random() * amplify;
          return Math.max(0.08, Math.min(1, value + (target - value) * 0.6));
        })
      );
    }, 110);

    return () => window.clearInterval(interval);
  }, [mode]);

  useEffect(() => {
    return () => {
      wakeEnabledRef.current = false;
      try {
        wakeRef.current?.abort();
      } catch {
        // Already stopped.
      }
      try {
        pttRef.current?.abort();
      } catch {
        // Already stopped.
      }
      releaseAudio();
    };
  }, [releaseAudio]);

  return {
    speechSupported,
    autoSpeak,
    muted,
    isPlaying,
    isPaused,
    isSynthesizing,
    isListeningPtt,
    wakeEnabled,
    voiceError,
    transcriptPreview,
    bars,
    mode,
    toggleAutoSpeak,
    toggleMute,
    playPause,
    stopPlayback,
    startPtt,
    stopPtt,
    toggleWake,
    speak,
  };
}
