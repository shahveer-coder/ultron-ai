import type { MemoryRecord } from "@/lib/memory/types";

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "is",
  "are",
  "was",
  "were",
  "be",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "at",
  "by",
  "from",
  "as",
  "it",
  "this",
  "that",
  "my",
  "your",
  "i",
  "you",
  "me",
  "we",
  "ultron",
  "hello",
  "hi",
  "hey",
  "please",
  "can",
  "could",
  "would",
  "what",
  "how",
]);

export function extractQueryKeywords(queryText: string): string[] {
  const tokens = queryText
    .toLowerCase()
    .replace(/[^a-z0-9_\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));

  return Array.from(new Set(tokens)).slice(0, 12);
}

export function scoreMemoryRelevance(
  memory: MemoryRecord,
  keywords: string[],
  nowMs = Date.now()
): number {
  const haystack = `${memory.content} ${memory.tags.join(" ")} ${memory.category}`.toLowerCase();

  let keywordHits = 0;
  for (const kw of keywords) {
    if (haystack.includes(kw)) {
      keywordHits += 1;
    }
  }

  const updatedMs = Date.parse(memory.updatedAt) || nowMs;
  const ageDays = Math.max(0, (nowMs - updatedMs) / (1000 * 60 * 60 * 24));
  const recencyBoost = 1 / (1 + ageDays / 14); // 1.0 when fresh, ~0.5 at 2 weeks

  const importanceScore = memory.importance * 1.5;
  const keywordScore = keywordHits * 6;

  return keywordScore + importanceScore + recencyBoost;
}

export function rankRelevantMemories(
  candidates: MemoryRecord[],
  queryText: string,
  limit = 6
): MemoryRecord[] {
  const keywords = extractQueryKeywords(queryText);
  const nowMs = Date.now();

  return [...candidates]
    .sort((a, b) => {
      const scoreDiff =
        scoreMemoryRelevance(b, keywords, nowMs) -
        scoreMemoryRelevance(a, keywords, nowMs);
      if (Math.abs(scoreDiff) > 0.0001) {
        return scoreDiff;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, limit);
}
