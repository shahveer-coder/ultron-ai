import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildGoogleAuthUrl, createOAuthState, consumeOAuthState } from "@/lib/google/oauth";
import { executeGoogleTool } from "@/lib/google/tools";
import {
  deleteGoogleTokens,
  getGoogleTokens,
  saveGoogleTokens,
} from "@/lib/google/tokenStore";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";

describe("Google integration: encrypted token storage and tool guards", () => {
  const originalEnv = process.env;
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ultron-google-test-"));
    dbPath = path.join(tempDir, "ultron-google.sqlite");
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      SESSION_SECRET: TEST_SECRET,
      SQLITE_DB_PATH: dbPath,
      GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "test-client-secret",
      GOOGLE_REDIRECT_URI: "http://localhost:3000/api/auth/google/callback",
      ULTRON_HOLIDAY_COUNTRY: "india",
    };
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("round-trips tokens encrypted at rest and deletes them", async () => {
    await saveGoogleTokens({
      userId: "operator",
      accessToken: "access-token-value",
      refreshToken: "refresh-token-value",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      scope: "https://www.googleapis.com/auth/calendar.events",
      email: "operator@example.com",
      updatedAt: new Date().toISOString(),
    });

    const stored = await getGoogleTokens("operator");
    expect(stored?.accessToken).toBe("access-token-value");
    expect(stored?.refreshToken).toBe("refresh-token-value");
    expect(stored?.email).toBe("operator@example.com");

    const rawDb = fs.readFileSync(dbPath);
    expect(rawDb.includes(Buffer.from("refresh-token-value"))).toBe(false);

    await deleteGoogleTokens("operator");
    expect(await getGoogleTokens("operator")).toBeNull();
  });

  it("builds a consent URL with offline access and one-time state", () => {
    const state = createOAuthState(
      "operator",
      "http://localhost:3000",
      "http://localhost:3000/api/auth/google/callback"
    );
    const url = new URL(
      buildGoogleAuthUrl({
        state,
        redirectUri: "http://localhost:3000/api/auth/google/callback",
      })
    );

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("client_id")).toContain("apps.googleusercontent.com");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe(state);
    expect(url.searchParams.get("scope")).toContain("youtube.readonly");
    expect(url.searchParams.get("scope")).toContain("calendar.events");

    expect(consumeOAuthState(state)?.userId).toBe("operator");
    expect(consumeOAuthState(state)).toBeNull();
  });

  it("searches YouTube through keyless public instances and fails over", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.piped.private.coffee")) {
        return new Response("down", { status: 503 });
      }
      if (url.includes("/search?q=")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                url: "/watch?v=dQw4w9WgXcQ",
                title: "Lofi Beats",
                uploaderName: "Chill Radio",
                uploadedDate: "2 days ago",
                shortDescription: "Relaxing mix",
              },
            ],
          }),
          { status: 200 }
        );
      }
      // Holidays request from calendar tool test path; not used here.
      return new Response(JSON.stringify({ holidays: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeGoogleTool(
      "youtube_search",
      { query: "lofi beats", maxResults: 3 },
      "operator"
    );
    expect(result.status).toBe("ok");
    const results = result.results as Array<{ videoId: string; title: string; url: string }>;
    expect(results[0]?.videoId).toBe("dQw4w9WgXcQ");
    expect(results[0]?.title).toBe("Lofi Beats");
    expect(results[0]?.url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("creates and lists local calendar events with public holidays", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          holidays: [
            { name: "Republic Day", date: "2026-01-26", kind: "public" },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const created = await executeGoogleTool(
      "calendar_create_event",
      {
        summary: "Team Standup",
        startTime: "2026-01-26T10:00:00.000Z",
        endTime: "2026-01-26T11:00:00.000Z",
      },
      "operator"
    );
    expect(created.status).toBe("ok");

    const listed = await executeGoogleTool(
      "calendar_list_events",
      {
        timeMin: "2026-01-25T00:00:00.000Z",
        timeMax: "2026-01-27T00:00:00.000Z",
      },
      "operator"
    );
    expect(listed.status).toBe("ok");
    const events = listed.events as Array<{ title: string; kind: string }>;
    expect(events.some((ev) => ev.title === "Team Standup" && ev.kind === "event")).toBe(true);
    expect(events.some((ev) => ev.title === "Republic Day" && ev.kind === "holiday")).toBe(true);
  });

  it("rejects invalid calendar event arguments before saving", async () => {
    const result = await executeGoogleTool(
      "calendar_create_event",
      {
        summary: "Standup",
        startTime: "2026-12-06T10:00:00.000Z",
        endTime: "2026-12-06T09:00:00.000Z",
      },
      "operator"
    );
    expect(result.status).toBe("error");
    expect(String(result.error)).toContain("endTime must be after startTime");
  });
});
