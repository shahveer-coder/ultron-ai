"use client";

import React, { useState } from "react";
import { Check, Pencil, Sparkles, X } from "lucide-react";
import {
  MEMORY_CATEGORIES,
  type MemoryCategory,
  type MemoryProposal,
} from "@/lib/memory/types";

interface MemoryProposalCardProps {
  proposal: MemoryProposal;
  onApproved: () => void;
}

export function MemoryProposalCard({
  proposal,
  onApproved,
}: MemoryProposalCardProps) {
  const [status, setStatus] = useState<"pending" | "saving" | "saved" | "dismissed">(
    "pending"
  );
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(proposal.content);
  const [category, setCategory] = useState<MemoryCategory>(proposal.category);
  const [error, setError] = useState<string | null>(null);

  async function handleApprove() {
    setStatus("saving");
    setError(null);

    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          content: content.trim(),
          tags: proposal.tags,
          importance: proposal.importance,
          approved: true,
        }),
      });

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not store memory.");
      }

      setStatus("saved");
      setEditing(false);
      onApproved();
    } catch (err) {
      setStatus("pending");
      setError(err instanceof Error ? err.message : "Failed to save memory.");
    }
  }

  if (status === "dismissed") {
    return (
      <div className="mt-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 font-mono text-[11px] text-zinc-500">
        Memory suggestion dismissed.
      </div>
    );
  }

  if (status === "saved") {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-300">
        <Check className="h-3.5 w-3.5" />
        <span>Saved to persistent memory: &ldquo;{content.trim()}&rdquo;</span>
      </div>
    );
  }

  return (
    <div className="mt-2.5 rounded-xl border border-red-500/30 bg-black/60 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-red-400 uppercase">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Memory Approval Request • {category}</span>
        </div>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
        >
          <Pencil className="h-3 w-3" />
          <span>{editing ? "Done" : "Edit"}</span>
        </button>
      </div>

      {editing ? (
        <div className="mt-2 space-y-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 focus:border-red-500 focus:outline-none"
          >
            {MEMORY_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={2}
            maxLength={1000}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 focus:border-red-500 focus:outline-none"
          />
        </div>
      ) : (
        <p className="mt-1.5 text-sm text-zinc-200">{content}</p>
      )}

      {proposal.reason && (
        <p className="mt-1 text-[11px] text-zinc-400">{proposal.reason}</p>
      )}

      {error && (
        <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
          {error}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={status === "saving" || content.trim().length < 3}
          onClick={handleApprove}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold tracking-wider text-white uppercase transition hover:bg-red-500 disabled:opacity-50"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{status === "saving" ? "Saving..." : "Approve & Save"}</span>
        </button>
        <button
          type="button"
          disabled={status === "saving"}
          onClick={() => setStatus("dismissed")}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 transition hover:border-zinc-500"
        >
          <X className="h-3.5 w-3.5" />
          <span>Dismiss</span>
        </button>
      </div>
    </div>
  );
}
