import { getDefaultTimeZone } from "@/lib/google/config";
import { refreshGoogleAccessToken, revokeGoogleToken } from "@/lib/google/oauth";
import { getGoogleTokens, saveGoogleTokens, type GoogleTokenRecord } from "@/lib/google/tokenStore";

const YOUTUBE_SEARCH_ENDPOINT = "https://www.googleapis.com/youtube/v3/search";
const CALENDAR_EVENTS_ENDPOINT =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export class GoogleNotConnectedError extends Error {
  constructor(
    message = "Google account is not connected. Press Connect Google in the HUD to link YouTube and Calendar."
  ) {
    super(message);
    this.name = "GoogleNotConnectedError";
  }
}

export class GoogleApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
  }
}

export interface GoogleConnectionStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  scopes: string[];
  connectedAt: string | null;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string } | string;
    };
    if (typeof body.error === "string") return body.error;
    if (body.error?.message) return body.error.message;
  } catch {
    // Fall through to the generic message.
  }
  return `Google API request failed with status ${response.status}.`;
}

async function getValidAccessToken(userId: string): Promise<string> {
  const record = await getGoogleTokens(userId);
  if (!record) {
    throw new GoogleNotConnectedError();
  }

  const expiresAt = new Date(record.expiresAt).getTime();
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() > 60_000) {
    return record.accessToken;
  }

  if (!record.refreshToken) {
    throw new GoogleNotConnectedError(
      "Google session expired and no refresh token is stored. Reconnect your Google account."
    );
  }

  const refreshed = await refreshGoogleAccessToken(record.refreshToken);
  const updated: GoogleTokenRecord = {
    ...record,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? record.refreshToken,
    expiresAt: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    scope: refreshed.scope ?? record.scope,
  };
  await saveGoogleTokens(updated);
  return updated.accessToken;
}

async function googleGet(
  userId: string,
  url: URL
): Promise<Record<string, unknown>> {
  const accessToken = await getValidAccessToken(userId);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new GoogleApiError(await readErrorMessage(response), response.status);
  }

  return (await response.json()) as Record<string, unknown>;
}

export async function getGoogleConnectionStatus(
  userId: string
): Promise<GoogleConnectionStatus> {
  const record = await getGoogleTokens(userId);
  return {
    configured: true,
    connected: Boolean(record),
    email: record?.email ?? null,
    scopes: record?.scope ? record.scope.split(/\s+/).filter(Boolean) : [],
    connectedAt: record?.updatedAt ?? null,
  };
}

export async function disconnectGoogle(userId: string): Promise<void> {
  const record = await getGoogleTokens(userId);
  if (!record) return;

  const tokenToRevoke = record.refreshToken ?? record.accessToken;
  await revokeGoogleToken(tokenToRevoke);

  const { deleteGoogleTokens } = await import("@/lib/google/tokenStore");
  await deleteGoogleTokens(userId);
}

export interface YouTubeSearchOptions {
  query: string;
  maxResults?: number;
}

export interface YouTubeVideoResult {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  url: string;
  description: string;
}

export async function searchYouTube(
  userId: string,
  options: YouTubeSearchOptions
): Promise<{ query: string; results: YouTubeVideoResult[] }> {
  const maxResults = Math.min(Math.max(options.maxResults ?? 5, 1), 10);
  const url = new URL(YOUTUBE_SEARCH_ENDPOINT);
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("maxResults", String(maxResults));
  url.searchParams.set("q", options.query);

  const data = await googleGet(userId, url);
  const items = Array.isArray(data.items)
    ? (data.items as Array<Record<string, unknown>>)
    : [];

  const results = items.map((item) => {
    const id = (item.id ?? {}) as { videoId?: string };
    const snippet = (item.snippet ?? {}) as {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      description?: string;
    };
    return {
      videoId: id.videoId ?? "",
      title: snippet.title ?? "Untitled video",
      channelTitle: snippet.channelTitle ?? "Unknown channel",
      publishedAt: snippet.publishedAt ?? "",
      url: id.videoId ? `https://www.youtube.com/watch?v=${id.videoId}` : "",
      description: snippet.description ?? "",
    };
  });

  return { query: options.query, results };
}

export interface CalendarListOptions {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  query?: string;
}

export interface CalendarEventSummary {
  id: string;
  title: string;
  start: string;
  end: string;
  location: string | null;
  link: string | null;
}

export async function listCalendarEvents(
  userId: string,
  options: CalendarListOptions = {}
): Promise<{
  timeMin: string;
  timeMax: string;
  events: CalendarEventSummary[];
}> {
  const maxResults = Math.min(Math.max(options.maxResults ?? 10, 1), 50);
  const timeMin = options.timeMin ?? new Date().toISOString();
  const timeMax =
    options.timeMax ??
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const url = new URL(CALENDAR_EVENTS_ENDPOINT);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("maxResults", String(maxResults));
  if (options.query?.trim()) {
    url.searchParams.set("q", options.query.trim());
  }

  const data = await googleGet(userId, url);
  const items = Array.isArray(data.items)
    ? (data.items as Array<Record<string, unknown>>)
    : [];

  const events = items.map((item) => {
    const start = (item.start ?? {}) as { dateTime?: string; date?: string };
    const end = (item.end ?? {}) as { dateTime?: string; date?: string };
    return {
      id: typeof item.id === "string" ? item.id : "",
      title: typeof item.summary === "string" ? item.summary : "(No title)",
      start: start.dateTime ?? start.date ?? "",
      end: end.dateTime ?? end.date ?? "",
      location: typeof item.location === "string" ? item.location : null,
      link: typeof item.htmlLink === "string" ? item.htmlLink : null,
    };
  });

  return { timeMin, timeMax, events };
}

export interface CalendarCreateOptions {
  summary: string;
  startTime: string;
  endTime: string;
  timeZone?: string;
  description?: string;
  location?: string;
}

export async function createCalendarEvent(
  userId: string,
  options: CalendarCreateOptions
): Promise<{
  created: true;
  id: string;
  title: string;
  start: string;
  end: string;
  link: string | null;
}> {
  const accessToken = await getValidAccessToken(userId);
  const timeZone = options.timeZone?.trim() || getDefaultTimeZone();

  const body = {
    summary: options.summary,
    description: options.description,
    location: options.location,
    start: { dateTime: options.startTime, timeZone },
    end: { dateTime: options.endTime, timeZone },
  };

  const response = await fetch(CALENDAR_EVENTS_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new GoogleApiError(await readErrorMessage(response), response.status);
  }

  const created = (await response.json()) as {
    id?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };

  return {
    created: true,
    id: created.id ?? "",
    title: options.summary,
    start: created.start?.dateTime ?? created.start?.date ?? options.startTime,
    end: created.end?.dateTime ?? created.end?.date ?? options.endTime,
    link: created.htmlLink ?? null,
  };
}
