"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Brain,
  Check,
  Database,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  MEMORY_CATEGORIES,
  type MemoryCategory,
  type MemoryRecord,
} from "@/lib/memory/types";

interface MemoryDrawerProps {
  open: boolean;
  refreshSignal: number;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

export function MemoryDrawer({
  open,
  refreshSignal,
  onClose,
  onCountChange,
}: MemoryDrawerProps) {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [engine, setEngine] = useState<string>("checking");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");

  // Manual add form
  const [showAdd, setShowAdd] = useState(false);
  const [newCategory, setNewCategory] = useState<MemoryCategory>("preference");
  const [newContent, setNewContent] = useState("");
  const [newImportance, setNewImportance] = useState(3);
  const [submitting, setSubmitting] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>("fact");
  const [editContent, setEditContent] = useState("");
  const [editImportance, setEditImportance] = useState(3);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterCategory !== "all") params.set("category", filterCategory);
      if (search.trim()) params.set("q", search.trim());

      const res = await fetch(`/api/memories?${params.toString()}`);
      const data = (await res.json()) as {
        memories?: MemoryRecord[];
        engine?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Unable to load memories.");
      }

      const list = data.memories ?? [];
      setMemories(list);
      setEngine(data.engine ?? "unknown");
      if (filterCategory === "all" && !search.trim()) {
        onCountChange?.(list.length);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load memories.");
    } finally {
      setLoading(false);
    }
  }, [filterCategory, search, onCountChange]);

  useEffect(() => {
    if (open) {
      void loadMemories();
    }
  }, [open, refreshSignal, loadMemories]);

  async function handleAddMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!newContent.trim() || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: newCategory,
          content: newContent.trim(),
          tags: [],
          importance: newImportance,
          approved: true,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not store memory.");
      }
      setNewContent("");
      setShowAdd(false);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to store memory.");
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(mem: MemoryRecord) {
    setEditingId(mem.id);
    setEditCategory(mem.category);
    setEditContent(mem.content);
    setEditImportance(mem.importance);
    setError(null);
  }

  async function handleSaveEdit(id: string) {
    if (!editContent.trim() || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/memories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: editCategory,
          content: editContent.trim(),
          importance: editImportance,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not update memory.");
      }
      setEditingId(null);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update memory.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      const res = await fetch(`/api/memories/${id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not delete memory.");
      }
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete memory.");
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Long-Term Memory Bank"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-red-500/25 bg-[#08090e] shadow-[0_0_60px_rgba(0,0,0,0.85)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-red-500/20 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5 text-red-400" />
            <div>
              <h2
                className="text-sm font-semibold tracking-[0.2em] text-zinc-100 uppercase"
                style={{ fontFamily: "var(--font-orbitron)" }}
              >
                Memory Bank
              </h2>
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400 uppercase">
                <Database className="h-3 w-3 text-red-400" />
                <span>Engine: {engine} • Secret Guard Active</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory bank"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="space-y-3 border-b border-zinc-800/80 px-5 py-3">
          <div className="flex gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search memories..."
                className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none"
              />
            </div>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-200 focus:border-red-500 focus:outline-none"
            >
              <option value="all">All</option>
              {MEMORY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>

          {showAdd && (
            <form
              onSubmit={handleAddMemory}
              className="space-y-2.5 rounded-xl border border-red-500/25 bg-black/60 p-3"
            >
              <div className="flex gap-2">
                <select
                  value={newCategory}
                  onChange={(e) =>
                    setNewCategory(e.target.value as MemoryCategory)
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  {MEMORY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <select
                  value={newImportance}
                  onChange={(e) => setNewImportance(Number(e.target.value))}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      Importance {lvl}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="Store a preference, fact, or workflow note (no passwords or API keys)..."
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-red-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || newContent.trim().length < 3}
                  className="rounded-lg bg-red-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  {submitting ? "Saving..." : "Save Memory"}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Memory List */}
        <div className="ultron-scroll flex-1 space-y-3 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200">
              {error}
            </div>
          )}

          {loading ? (
            <p className="font-mono text-xs text-zinc-400">
              Querying persistent memory database...
            </p>
          ) : memories.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-center text-xs text-zinc-400">
              No memories stored yet. Share a preference or fact with ULTRON, or
              click <strong>Add</strong> above.
            </div>
          ) : (
            memories.map((mem) => (
              <div
                key={mem.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950/85 p-3.5 transition hover:border-red-500/30"
              >
                {editingId === mem.id ? (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as MemoryCategory)
                        }
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
                      >
                        {MEMORY_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <select
                        value={editImportance}
                        onChange={(e) =>
                          setEditImportance(Number(e.target.value))
                        }
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200"
                      >
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <option key={lvl} value={lvl}>
                            Importance {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      rows={2}
                      maxLength={1000}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 focus:border-red-500 focus:outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submitting || editContent.trim().length < 3}
                        onClick={() => handleSaveEdit(mem.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs text-white"
                      >
                        <Check className="h-3 w-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 font-mono text-[10px] text-red-300 uppercase">
                          {mem.category}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          IMP {mem.importance}/5
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(mem)}
                          aria-label="Edit memory"
                          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mem.id)}
                          aria-label="Delete memory"
                          className="rounded-md p-1 text-zinc-400 hover:bg-red-950/50 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-200">
                      {mem.content}
                    </p>
                    <p className="mt-2 font-mono text-[10px] text-zinc-500">
                      Updated {new Date(mem.updatedAt).toLocaleString()}
                    </p>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
