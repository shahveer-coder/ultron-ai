"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  FileText,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { MemoryProposalCard } from "@/components/MemoryProposalCard";
import type { MemoryProposal } from "@/lib/memory/types";

export interface RecalledMemorySummary {
  id: string;
  category: string;
  content: string;
}

export type UiAttachment =
  | {
      type: "image";
      mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
      /** Base64 data without the data URL prefix. */
      data: string;
      name: string;
    }
  | {
      type: "text";
      mimeType?: string;
      name: string;
      text: string;
    };

export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  model?: string;
  attachments?: UiAttachment[];
  recalledMemories?: RecalledMemorySummary[];
  memoryProposals?: MemoryProposal[];
}

interface ChatPanelProps {
  messages: UiMessage[];
  isLoading: boolean;
  error: string | null;
  onSendMessage: (content: string, attachments?: UiAttachment[]) => Promise<void>;
  onClearChat: () => void;
  onMemoryApproved: () => void;
  voiceControls?: React.ReactNode;
}

const STARTER_PROMPTS = [
  "Remember that I prefer concise, technical morning briefings.",
  "What do you remember about my preferences?",
  "Help me structure a high-focus schedule for today.",
];

const MAX_ATTACHMENTS = 4;
const MAX_IMAGE_EDGE = 1280;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_TEXT_FILE_CHARS = 60_000;
const ACCEPTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const TEXT_FILE_EXTENSIONS = [".txt", ".md", ".csv", ".json", ".log"];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load this image."));
    img.src = src;
  });
}

async function imageFileToAttachment(
  file: File
): Promise<Extract<UiAttachment, { type: "image" }>> {
  if (file.size > MAX_IMAGE_BYTES && file.type !== "image/gif") {
    throw new Error(`${file.name} is too large. Max image size is 2 MB.`);
  }

  if (file.type === "image/gif") {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`${file.name} is too large. Max image size is 2 MB.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(",")[1] ?? "";
    if (!base64) throw new Error(`Could not read ${file.name}.`);
    return {
      type: "image",
      mimeType: "image/gif",
      data: base64,
      name: file.name,
    };
  }

  // Downscale and re-encode photos/screenshots so uploads stay small.
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(dataUrl);
  const scale = Math.min(
    1,
    MAX_IMAGE_EDGE / Math.max(img.width || 1, img.height || 1)
  );
  const width = Math.max(1, Math.round((img.width || 1) * scale));
  const height = Math.max(1, Math.round((img.height || 1) * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing is not supported in this browser.");
  // White background so transparent PNGs do not turn black in JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const encoded = canvas.toDataURL("image/jpeg", 0.85);
  const base64 = encoded.split(",")[1] ?? "";
  if (!base64) throw new Error(`Could not process ${file.name}.`);
  return {
    type: "image",
    mimeType: "image/jpeg",
    data: base64,
    name: file.name,
  };
}

async function fileToAttachment(file: File): Promise<UiAttachment> {
  if (ACCEPTED_IMAGE_TYPES.has(file.type)) {
    return imageFileToAttachment(file);
  }

  const lowerName = file.name.toLowerCase();
  const looksLikeText =
    file.type.startsWith("text/") ||
    file.type === "application/json" ||
    TEXT_FILE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  if (looksLikeText) {
    const text = await file.text();
    if (text.length > MAX_TEXT_FILE_CHARS) {
      throw new Error(
        `${file.name} is too large. Max text file size is ${MAX_TEXT_FILE_CHARS} characters.`
      );
    }
    return {
      type: "text",
      mimeType: file.type || undefined,
      name: file.name,
      text,
    };
  }

  throw new Error(
    `${file.name}: unsupported file type. Send images or text files (.txt, .md, .csv, .json).`
  );
}

function attachmentPreviewSrc(
  attachment: Extract<UiAttachment, { type: "image" }>
): string {
  return `data:${attachment.mimeType};base64,${attachment.data}`;
}

export function ChatPanel({
  messages,
  isLoading,
  error,
  onSendMessage,
  onClearChat,
  onMemoryApproved,
  voiceControls,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<UiAttachment[]>(
    []
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const busy = isLoading || isProcessingFiles;

  async function submitMessage() {
    const trimmed = input.trim();
    if ((!trimmed && pendingAttachments.length === 0) || busy) return;
    const attachmentsToSend = pendingAttachments;
    setInput("");
    setPendingAttachments([]);
    setAttachmentError(null);
    await onSendMessage(
      trimmed,
      attachmentsToSend.length > 0 ? attachmentsToSend : undefined
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitMessage();
  }

  async function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      await submitMessage();
    }
  }

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    setAttachmentError(null);
    setIsProcessingFiles(true);
    const accepted: UiAttachment[] = [];
    const errors: string[] = [];

    const remaining = MAX_ATTACHMENTS - pendingAttachments.length;
    if (files.length > remaining) {
      errors.push(`You can attach at most ${MAX_ATTACHMENTS} files per message.`);
    }

    for (const file of files.slice(0, Math.max(0, remaining))) {
      try {
        accepted.push(await fileToAttachment(file));
      } catch (err) {
        errors.push(
          err instanceof Error ? err.message : `Could not attach ${file.name}.`
        );
      }
    }

    if (accepted.length > 0) {
      setPendingAttachments((prev) => [...prev, ...accepted].slice(0, MAX_ATTACHMENTS));
    }
    if (errors.length > 0) {
      setAttachmentError(errors.join(" "));
    }
    setIsProcessingFiles(false);
  }

  function removePendingAttachment(index: number) {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== index));
    setAttachmentError(null);
  }

  return (
    <section
      aria-label="ULTRON chat interface"
      className="flex h-full min-h-0 flex-col rounded-2xl border border-red-500/20 bg-[#0a0b10]/85 shadow-[0_0_50px_rgba(0,0,0,0.65)] backdrop-blur-md"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between border-b border-red-500/15 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
          <h2
            className="text-xs font-semibold tracking-[0.2em] text-zinc-200 uppercase sm:text-sm"
            style={{ fontFamily: "var(--font-orbitron)" }}
          >
            Command Console
          </h2>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/70 bg-zinc-900/70 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-red-500/40 hover:text-red-300 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Message Stream */}
      <div className="ultron-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs font-medium text-red-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Neural Brain + Persistent Memory Online</span>
            </div>
            <h3
              className="text-lg font-semibold tracking-wide text-zinc-100 sm:text-xl"
              style={{ fontFamily: "var(--font-orbitron)" }}
            >
              Awaiting Operator Directive
            </h3>
            <p className="mt-2 max-w-md text-sm text-zinc-400">
              Relevant memories are retrieved automatically at conversation
              start. New memories always require your explicit approval.
            </p>
            <div className="mt-6 grid w-full max-w-lg gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSendMessage(prompt)}
                  disabled={busy}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-left text-xs text-zinc-300 transition hover:border-red-500/45 hover:bg-red-950/20 hover:text-zinc-100 sm:text-sm"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2 font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  <span className={isUser ? "text-zinc-400" : "text-red-400"}>
                    {isUser ? "OPERATOR" : "ULTRON"}
                  </span>
                  <span>•</span>
                  <span>
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {msg.model && !isUser && (
                    <>
                      <span>•</span>
                      <span className="text-zinc-500">{msg.model}</span>
                    </>
                  )}
                  {!isUser &&
                    msg.recalledMemories &&
                    msg.recalledMemories.length > 0 && (
                      <span
                        title={msg.recalledMemories
                          .map((m) => `[${m.category}] ${m.content}`)
                          .join("\n")}
                        className="inline-flex items-center gap-1 rounded-full border border-red-500/25 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-300"
                      >
                        <Brain className="h-2.5 w-2.5" />
                        <span>
                          Recalled {msg.recalledMemories.length}{" "}
                          {msg.recalledMemories.length === 1
                            ? "memory"
                            : "memories"}
                        </span>
                      </span>
                    )}
                </div>

                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap sm:max-w-[80%] ${
                    isUser
                      ? "border border-zinc-700/70 bg-zinc-800/80 text-zinc-100"
                      : "border border-red-500/25 bg-gradient-to-br from-red-950/35 to-zinc-900/90 text-zinc-100 shadow-[0_0_24px_rgba(255,30,56,0.08)]"
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {msg.attachments.map((attachment, idx) =>
                        attachment.type === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={`${msg.id}-att-${idx}`}
                            src={attachmentPreviewSrc(attachment)}
                            alt={attachment.name}
                            className="max-h-48 max-w-full rounded-lg border border-zinc-700/70 object-contain"
                          />
                        ) : (
                          <span
                            key={`${msg.id}-att-${idx}`}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-zinc-700/70 bg-zinc-900/70 px-2 py-1 text-xs text-zinc-300"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            <span className="truncate">{attachment.name}</span>
                          </span>
                        )
                      )}
                    </div>
                  )}

                  {msg.content}

                  {!isUser &&
                    msg.memoryProposals &&
                    msg.memoryProposals.length > 0 && (
                      <div className="mt-2 space-y-2">
                        {msg.memoryProposals.map((proposal) => (
                          <MemoryProposalCard
                            key={proposal.proposalId}
                            proposal={proposal}
                            onApproved={onMemoryApproved}
                          />
                        ))}
                      </div>
                    )}
                </div>
              </div>
            );
          })
        )}

        {isLoading && (
          <div className="flex flex-col items-start">
            <span className="mb-1 font-mono text-[10px] tracking-wider text-red-400 uppercase">
              ULTRON • PROCESSING
            </span>
            <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-950/20 px-4 py-3 text-sm text-red-200">
              <span className="h-2 w-2 animate-bounce rounded-full bg-red-500 [animation-delay:-0.2s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-red-500 [animation-delay:-0.1s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-red-500" />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/30 px-4 py-3 text-xs text-amber-200 sm:text-sm"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{error}</span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Voice Controls */}
      {voiceControls && (
        <div className="border-t border-red-500/15 bg-black/40 px-3 pt-3 sm:px-4">
          {voiceControls}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-red-500/15 bg-black/40 p-3 sm:p-4"
      >
        {attachmentError && (
          <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>{attachmentError}</span>
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pendingAttachments.map((attachment, idx) => (
              <div
                key={`pending-${idx}-${attachment.name}`}
                className="relative flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900/80 p-1.5 pr-7 text-xs text-zinc-300"
              >
                {attachment.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={attachmentPreviewSrc(attachment)}
                    alt={attachment.name}
                    className="h-12 w-12 rounded object-cover"
                  />
                ) : (
                  <FileText className="h-5 w-5 shrink-0 text-zinc-400" />
                )}
                <span className="max-w-[120px] truncate">{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => removePendingAttachment(idx)}
                  aria-label={`Remove ${attachment.name}`}
                  className="absolute top-1 right-1 rounded p-0.5 text-zinc-400 transition hover:bg-zinc-700 hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 rounded-xl border border-zinc-800 bg-zinc-950/90 p-2 focus-within:border-red-500/60 focus-within:shadow-[0_0_20px_rgba(255,30,56,0.16)]">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,.txt,.md,.csv,.json,.log"
            onChange={handleFilesSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || pendingAttachments.length >= MAX_ATTACHMENTS}
            aria-label="Attach image or text file"
            title="Attach image or text file (max 4)"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-700/70 bg-zinc-900/70 text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            maxLength={4000}
            placeholder={
              isProcessingFiles
                ? "Preparing attachment..."
                : "Issue a command or ask ULTRON..."
            }
            disabled={busy}
            className="ultron-scroll max-h-36 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={
              busy || (!input.trim() && pendingAttachments.length === 0)
            }
            aria-label="Send message"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold tracking-wider text-white uppercase shadow-[0_0_18px_rgba(255,30,56,0.45)] transition hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none"
          >
            <Send className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Transmit</span>
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between px-1 font-mono text-[10px] text-zinc-500">
          <span>Enter to send • Shift+Enter for newline • Attach pics with paperclip</span>
          <span>{input.length}/4000</span>
        </div>
      </form>
    </section>
  );
}
