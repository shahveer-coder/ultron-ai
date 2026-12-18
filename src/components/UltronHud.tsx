"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Brain,
  Calendar,
  Cpu,
  Database,
  Globe,
  LogOut,
  Menu,
  Mic,
  Newspaper,
  ShieldCheck,
  TrendingUp,
  X,
  Youtube,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import {
  ChatPanel,
  type RecalledMemorySummary,
  type UiAttachment,
  type UiMessage,
} from "@/components/ChatPanel";
import { MemoryDrawer } from "@/components/MemoryDrawer";
import { UltronCore, type CoreState } from "@/components/UltronCore";
import { VoiceControls } from "@/components/VoiceControls";
import { VoiceVisualizer } from "@/components/VoiceVisualizer";
import { WorldBriefingDrawer } from "@/components/WorldBriefingDrawer";
import { useVoiceAssistant } from "@/lib/voice/useVoiceAssistant";
import type { MemoryProposal } from "@/lib/memory/types";

interface HealthResponse {
  ok: boolean;
  services: {
    gemini: boolean;
    groq?: boolean;
    aiProvider?: string;
    auth: boolean;
    database: boolean;
    databaseEngine: string;
    elevenlabs: boolean;
    googleOAuth: boolean;
  };
}

interface SessionResponse {
  authenticated: boolean;
  configured: boolean;
  expiresAt?: string;
  error?: string;
}

interface ModuleStatusItem {
  name: string;
  phase: string;
  status: "online" | "pending";
  icon: React.ComponentType<{ className?: string }>;
}

const MODULES: ModuleStatusItem[] = [
  { name: "Neural Brain", phase: "Active", status: "online", icon: Cpu },
  { name: "Operator Auth & Cookie", phase: "Active", status: "online", icon: ShieldCheck },
  { name: "Long-Term Memory DB", phase: "Active", status: "online", icon: Brain },
  { name: "ElevenLabs Voice & Wake", phase: "Pending", status: "pending", icon: Mic },
  { name: "YouTube Search", phase: "Active", status: "online", icon: Youtube },
  { name: "Calendar & Holidays", phase: "Active", status: "online", icon: Calendar },
  { name: "Stocks & Daily Briefing", phase: "Active", status: "online", icon: TrendingUp },
  { name: "Public APIs World Data", phase: "Active", status: "online", icon: Globe },
];

export function UltronHud() {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [coreState, setCoreState] = useState<CoreState>("idle");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sessionState, setSessionState] = useState<{
    checked: boolean;
    authenticated: boolean;
    configured: boolean;
    error: string | null;
  }>({
    checked: false,
    authenticated: false,
    configured: true,
    error: null,
  });

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [worldDrawerOpen, setWorldDrawerOpen] = useState(false);
  const [memoryRefreshSignal, setMemoryRefreshSignal] = useState(0);
  const [memoryCount, setMemoryCount] = useState<number | null>(null);
  const sendCommandRef = useRef<((text: string) => Promise<void>) | null>(null);
  const voice = useVoiceAssistant({
    ttsConfigured: Boolean(health?.services.elevenlabs),
    onCommand: (text) => {
      void sendCommandRef.current?.(text);
    },
  });

  const refreshStatus = useCallback(async () => {
    try {
      const [healthRes, sessionRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/auth/session"),
      ]);
      const healthData = (await healthRes.json()) as HealthResponse;
      const sessionData = (await sessionRes.json()) as SessionResponse;
      setHealth(healthData);
      setSessionState({
        checked: true,
        authenticated: Boolean(sessionData.authenticated),
        configured: Boolean(sessionData.configured),
        error: sessionData.error ?? null,
      });
    } catch {
      setSessionState((prev) => ({ ...prev, checked: true }));
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!sessionState.authenticated) {
      setMemoryCount(null);
      return;
    }

    fetch("/api/memories")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { memories?: unknown[] } | null) => {
        if (data?.memories) {
          setMemoryCount(data.memories.length);
        }
      })
      .catch(() => {});
  }, [sessionState.authenticated, memoryRefreshSignal]);

  async function handleSendMessage(
    content: string,
    attachments?: UiAttachment[]
  ) {
    setError(null);
    const userMessage: UiMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      timestamp: new Date().toISOString(),
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
    };

    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setIsLoading(true);
    setCoreState("thinking");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory.map((m, index) => {
            const isLatest = index === nextHistory.length - 1;
            // Send attachments only with the newest message to keep payloads small.
            if (isLatest && m.attachments && m.attachments.length > 0) {
              return {
                role: m.role,
                content: m.content,
                attachments: m.attachments,
              };
            }
            return {
              role: m.role,
              content: m.content || "[attachment sent]",
            };
          }),
        }),
      });

      const payload = (await response.json()) as {
        reply?: string;
        model?: string;
        timestamp?: string;
        recalledMemories?: RecalledMemorySummary[];
        memoryProposals?: MemoryProposal[];
        error?: string;
      };

      if (response.status === 401) {
        setSessionState((prev) => ({ ...prev, authenticated: false }));
        throw new Error("Session expired. Please authenticate again.");
      }

      if (!response.ok || !payload.reply) {
        throw new Error(
          payload.error || "Unable to receive a response from ULTRON."
        );
      }

      const assistantMessage: UiMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: payload.reply,
        timestamp: payload.timestamp || new Date().toISOString(),
        model: payload.model,
        recalledMemories: payload.recalledMemories ?? [],
        memoryProposals: payload.memoryProposals ?? [],
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setCoreState("idle");

      if (voice.autoSpeak && !voice.muted) {
        void voice.speak(assistantMessage.content);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Communication error occurred.";
      setError(message);
      setCoreState("error");
    } finally {
      setIsLoading(false);
    }
  }

  sendCommandRef.current = handleSendMessage;

  async function handleLogout() {
    voice.stopPlayback();
    await fetch("/api/auth/logout", { method: "POST" });
    setSessionState((prev) => ({ ...prev, authenticated: false }));
    setMemoryDrawerOpen(false);
    setWorldDrawerOpen(false);
    setMessages([]);
    setError(null);
    setCoreState("idle");
  }

  function handleClearChat() {
    voice.stopPlayback();
    setMessages([]);
    setError(null);
    setCoreState("idle");
  }

  useEffect(() => {
    if (isLoading) return;
    if (voice.isSynthesizing || voice.isPlaying) {
      setCoreState("speaking");
    } else if (voice.isListeningPtt || voice.wakeEnabled) {
      setCoreState("listening");
    } else {
      setCoreState((prev) =>
        prev === "speaking" || prev === "listening" ? "idle" : prev
      );
    }
  }, [
    isLoading,
    voice.isSynthesizing,
    voice.isPlaying,
    voice.isListeningPtt,
    voice.wakeEnabled,
  ]);

  const voiceOnline = Boolean(health?.services.elevenlabs);
  const moduleItems: ModuleStatusItem[] = MODULES.map((mod) => {
    if (mod.name === "ElevenLabs Voice & Wake") {
      return {
        ...mod,
        phase: voiceOnline ? "Active" : "Pending",
        status: voiceOnline ? "online" : "pending",
      };
    }
    if (mod.name === "Neural Brain") {
      const brainReady = Boolean(
        health?.services.groq || health?.services.gemini
      );
      return {
        ...mod,
        name:
          health?.services.aiProvider === "groq"
            ? "Groq Neural Brain"
            : health?.services.aiProvider === "gemini"
              ? "Gemini Neural Brain"
              : "Neural Brain",
        phase: brainReady ? "Active" : "Pending",
        status: brainReady ? "online" : "pending",
      };
    }
    return mod;
  });

  const lastAssistantReply =
    [...messages].reverse().find((msg) => msg.role === "assistant")?.content ??
    null;

  const telemetryContent = (
    <div className="space-y-4">
      {/* Server & DB Readiness */}
      <div className="space-y-2 rounded-xl border border-red-500/20 bg-black/50 p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <Activity className="h-4 w-4 text-red-400" />
            <span>Neural Brain Link</span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
              !health
                ? "bg-zinc-800 text-zinc-400"
                : health.services.groq || health.services.gemini
                  ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border border-amber-500/30 bg-amber-500/15 text-amber-300"
            }`}
          >
            {!health
              ? "CHECKING"
              : health.services.aiProvider === "groq"
                ? "GROQ READY"
                : health.services.gemini
                  ? "GEMINI READY"
                  : "KEY MISSING"}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <Database className="h-4 w-4 text-red-400" />
            <span>Persistent Memory</span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
              !health
                ? "bg-zinc-800 text-zinc-400"
                : health.services.database
                  ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border border-amber-500/30 bg-amber-500/15 text-amber-300"
            }`}
          >
            {health?.services.databaseEngine ?? "CHECKING"}
          </span>
        </div>
      </div>

      <VoiceVisualizer
        mode={voice.mode}
        bars={voice.bars}
        transcriptPreview={voice.transcriptPreview}
      />

      {/* Memory Bank & World Hub Quick Buttons */}
      {sessionState.authenticated && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setMemoryDrawerOpen(true);
              setMobileDrawerOpen(false);
            }}
            className="flex w-full items-center justify-between rounded-xl border border-red-500/35 bg-red-950/25 px-3.5 py-2.5 text-xs font-medium text-red-200 transition hover:border-red-500/60 hover:bg-red-950/40"
          >
            <span className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-red-400" />
              <span>Inspect Memory Bank</span>
            </span>
            <span className="rounded-md bg-red-500/20 px-2 py-0.5 font-mono text-[10px] text-red-300">
              {memoryCount ?? "..."}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWorldDrawerOpen(true);
              setMobileDrawerOpen(false);
            }}
            className="flex w-full items-center justify-between rounded-xl border border-red-500/35 bg-red-950/25 px-3.5 py-2.5 text-xs font-medium text-red-200 transition hover:border-red-500/60 hover:bg-red-950/40"
          >
            <span className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-red-400" />
              <span>World &amp; Daily Briefing</span>
            </span>
            <span className="rounded-md bg-red-500/20 px-2 py-0.5 font-mono text-[10px] text-red-300">
              LIVE
            </span>
          </button>
        </div>
      )}

      {/* Staged Module Matrix */}
      <div className="rounded-xl border border-zinc-800/90 bg-black/40 p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <span
            className="text-[11px] font-semibold tracking-[0.18em] text-zinc-400 uppercase"
            style={{ fontFamily: "var(--font-orbitron)" }}
          >
            Subsystem Matrix
          </span>
          <Newspaper className="h-3.5 w-3.5 text-zinc-500" />
        </div>
        <ul className="space-y-1.5">
          {moduleItems.map((mod) => {
            const Icon = mod.icon;
            const isOnline = mod.status === "online";
            return (
              <li
                key={mod.name}
                className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      isOnline ? "text-red-400" : "text-zinc-500"
                    }`}
                  />
                  <span className={isOnline ? "text-zinc-200" : "text-zinc-400"}>
                    {mod.name}
                  </span>
                </div>
                <span
                  className={`font-mono text-[10px] uppercase ${
                    isOnline ? "text-red-400" : "text-zinc-500"
                  }`}
                >
                  {mod.phase}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );

  return (
    <div className="hud-grid relative flex h-dvh flex-col overflow-hidden bg-[#050508]">
      <div className="hud-vignette pointer-events-none fixed inset-0" />

      {/* Top HUD Header */}
      <header className="relative z-10 flex items-center justify-between border-b border-red-500/20 bg-black/60 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/10 shadow-[0_0_15px_rgba(255,30,56,0.3)]">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_10px_#ff1e38]" />
          </div>
          <div>
            <h1
              className="text-base font-bold tracking-[0.26em] text-zinc-100 sm:text-lg"
              style={{ fontFamily: "var(--font-orbitron)" }}
            >
              ULTRON
            </h1>
            <p className="font-mono text-[10px] tracking-widest text-zinc-400 uppercase">
              Personal AI Assistant // Persistent Memory Active
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {sessionState.authenticated && (
            <>
              <button
                type="button"
                onClick={() => setWorldDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-200 transition hover:border-red-500/60"
              >
                <Globe className="h-3.5 w-3.5 text-red-400" />
                <span className="hidden sm:inline">World &amp; Briefing</span>
              </button>
              <button
                type="button"
                onClick={() => setMemoryDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-200 transition hover:border-red-500/60"
              >
                <Brain className="h-3.5 w-3.5 text-red-400" />
                <span className="hidden sm:inline">Memories</span>
                {memoryCount !== null && (
                  <span className="font-mono text-[10px] text-red-300">
                    ({memoryCount})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                title="Lock session"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-red-500/40 hover:text-red-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setMobileDrawerOpen((prev) => !prev)}
            aria-label="Toggle subsystem matrix"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-red-500/40 lg:hidden"
          >
            {mobileDrawerOpen ? (
              <X className="h-4 w-4 text-red-400" />
            ) : (
              <Menu className="h-4 w-4 text-red-400" />
            )}
            <span className="hidden sm:inline">Systems</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-4 p-3 sm:p-5 lg:grid lg:grid-cols-[340px_1fr] lg:gap-6">
        {/* Compact Core Header on Mobile / Tablet */}
        <div className="flex items-center justify-between rounded-2xl border border-red-500/20 bg-[#0a0b10]/85 px-4 py-3 backdrop-blur-md lg:hidden">
          <UltronCore state={coreState} compact />
          <span className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
            {sessionState.authenticated ? "VERIFIED" : "LOCKED"}
          </span>
        </div>

        {/* Mobile Systems Drawer */}
        {mobileDrawerOpen && (
          <div className="rounded-2xl border border-red-500/25 bg-[#0a0b10]/95 p-4 backdrop-blur-md lg:hidden">
            {telemetryContent}
          </div>
        )}

        {/* Desktop Left Telemetry Sidebar */}
        <aside className="ultron-scroll hidden min-h-0 flex-col justify-between gap-4 overflow-y-auto rounded-2xl border border-red-500/20 bg-[#0a0b10]/85 p-4 shadow-[0_0_45px_rgba(0,0,0,0.65)] backdrop-blur-md lg:flex">
          <div className="flex shrink-0 flex-col items-center pt-1">
            <UltronCore state={coreState} />
          </div>
          {telemetryContent}
        </aside>

        {/* Main Panel: Auth Gate or Chat Console */}
        <div className="min-h-0 flex-1">
          {!sessionState.checked ? (
            <div className="flex h-full items-center justify-center rounded-2xl border border-red-500/20 bg-[#0a0b10]/85 font-mono text-xs text-zinc-400">
              Verifying operator session...
            </div>
          ) : !sessionState.authenticated ? (
            <AuthGate
              configured={sessionState.configured}
              configError={sessionState.error}
              onAuthenticated={() => {
                setSessionState((prev) => ({
                  ...prev,
                  authenticated: true,
                  error: null,
                }));
              }}
            />
          ) : (
            <ChatPanel
              messages={messages}
              isLoading={isLoading}
              error={error}
              onSendMessage={handleSendMessage}
              onClearChat={handleClearChat}
              onMemoryApproved={() => setMemoryRefreshSignal((n) => n + 1)}
              voiceControls={
                <VoiceControls
                  ttsConfigured={voiceOnline}
                  speechSupported={voice.speechSupported}
                  isPlaying={voice.isPlaying}
                  isPaused={voice.isPaused}
                  isSynthesizing={voice.isSynthesizing}
                  hasLastReply={lastAssistantReply !== null}
                  autoSpeak={voice.autoSpeak}
                  muted={voice.muted}
                  isListeningPtt={voice.isListeningPtt}
                  wakeEnabled={voice.wakeEnabled}
                  voiceError={voice.voiceError}
                  onToggleAutoSpeak={voice.toggleAutoSpeak}
                  onToggleMute={voice.toggleMute}
                  onPlayPause={() =>
                    voice.playPause(lastAssistantReply ?? undefined)
                  }
                  onStopPlayback={voice.stopPlayback}
                  onStartPtt={voice.startPtt}
                  onStopPtt={voice.stopPtt}
                  onToggleWake={voice.toggleWake}
                />
              }
            />
          )}
        </div>
      </main>

      {/* Memory Bank Drawer */}
      <MemoryDrawer
        open={memoryDrawerOpen}
        refreshSignal={memoryRefreshSignal}
        onClose={() => setMemoryDrawerOpen(false)}
        onCountChange={setMemoryCount}
      />

      {/* World, Stocks, Public APIs & Daily Briefing Drawer */}
      <WorldBriefingDrawer
        open={worldDrawerOpen}
        onClose={() => setWorldDrawerOpen(false)}
        ttsConfigured={voiceOnline}
        onSpeakBriefing={(text) => {
          void voice.speak(text);
        }}
      />
    </div>
  );
}
