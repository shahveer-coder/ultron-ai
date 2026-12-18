export type FetchLike = typeof fetch;

export interface YouTubeVideoResult {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string | null;
  url: string;
  description: string;
  source: string;
}

export class YouTubeSearchError extends Error {
  constructor(
    message = "YouTube search is temporarily unavailable. Try again in a moment."
  ) {
    super(message);
    this.name = "YouTubeSearchError";
  }
}

const PIPED_INSTANCES = [
  "https://api.piped.private.coffee",
  "https://pipedapi.ducks.party",
];

const INVIDIOUS_INSTANCES = [
  "https://yt.chocolatemoo53.com",
  "https://yewtu.be",
];

interface PipedItem {
  url?: string;
  type?: string;
  title?: string;
  uploaderName?: string;
  uploadedDate?: string | null;
  shortDescription?: string | null;
}

interface InvidiousItem {
  type?: string;
  videoId?: string;
  title?: string;
  author?: string;
  publishedText?: string | null;
  description?: string | null;
}

function extractVideoId(url: string | undefined): string | null {
  if (!url) return null;
  const match = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(url);
  return match ? match[1] : null;
}

async function searchPiped(
  instance: string,
  query: string,
  maxResults: number,
  fetchFn: FetchLike
): Promise<YouTubeVideoResult[]> {
  const url = `${instance}/search?q=${encodeURIComponent(query)}&filter=videos`;
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(7_000),
    headers: { Accept: "application/json", "User-Agent": "ULTRON-AI/1.0" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Piped ${instance} status ${response.status}`);

  const data = (await response.json()) as { items?: PipedItem[] };
  const host = new URL(instance).hostname;
  const results: YouTubeVideoResult[] = [];

  for (const item of data.items ?? []) {
    const videoId = extractVideoId(item.url);
    if (!videoId || !item.title) continue;
    results.push({
      videoId,
      title: item.title,
      channelTitle: item.uploaderName || "Unknown channel",
      publishedAt: item.uploadedDate ?? null,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      description: (item.shortDescription ?? "").slice(0, 240),
      source: `Piped (${host})`,
    });
    if (results.length >= maxResults) break;
  }

  if (results.length === 0) throw new Error(`Piped ${instance} returned no videos`);
  return results;
}

async function searchInvidious(
  instance: string,
  query: string,
  maxResults: number,
  fetchFn: FetchLike
): Promise<YouTubeVideoResult[]> {
  const url = `${instance}/api/v1/search?q=${encodeURIComponent(query)}&type=video`;
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(7_000),
    headers: { Accept: "application/json", "User-Agent": "ULTRON-AI/1.0" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Invidious ${instance} status ${response.status}`);
  }

  const data = (await response.json()) as InvidiousItem[] | { items?: InvidiousItem[] };
  const items = Array.isArray(data) ? data : (data.items ?? []);
  const host = new URL(instance).hostname;
  const results: YouTubeVideoResult[] = [];

  for (const item of items) {
    if (item.type && item.type !== "video") continue;
    if (!item.videoId || !item.title) continue;
    results.push({
      videoId: item.videoId,
      title: item.title,
      channelTitle: item.author || "Unknown channel",
      publishedAt: item.publishedText ?? null,
      url: `https://www.youtube.com/watch?v=${item.videoId}`,
      description: (item.description ?? "").slice(0, 240),
      source: `Invidious (${host})`,
    });
    if (results.length >= maxResults) break;
  }

  if (results.length === 0) {
    throw new Error(`Invidious ${instance} returned no videos`);
  }
  return results;
}

export async function searchYouTubePublic(
  query: string,
  maxResults = 5,
  fetchFn: FetchLike = fetch
): Promise<{ query: string; results: YouTubeVideoResult[] }> {
  const clean = query.trim();
  if (!clean) {
    throw new YouTubeSearchError("Search query is required.");
  }
  const limit = Math.min(Math.max(maxResults, 1), 10);

  const attempts: Array<Promise<YouTubeVideoResult[]>> = [
    ...PIPED_INSTANCES.map((instance) =>
      searchPiped(instance, clean, limit, fetchFn)
    ),
    ...INVIDIOUS_INSTANCES.map((instance) =>
      searchInvidious(instance, clean, limit, fetchFn)
    ),
  ];

  try {
    const results = await Promise.any(attempts);
    return { query: clean, results };
  } catch {
    throw new YouTubeSearchError();
  }
}
