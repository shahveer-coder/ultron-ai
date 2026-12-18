import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { handleChatRequest } from "@/lib/ai/chatHandler";
import {
  mapMessagesToGeminiContents,
  type GeminiClientLike,
} from "@/lib/ai/gemini";
import { SqliteMemoryRepository } from "@/lib/memory/sqliteStore";
import { ChatRequestSchema, MAX_MESSAGE_LENGTH } from "@/lib/validation/chat";
import { GET as healthGet } from "@/app/api/health/route";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_PASSCODE = "ultron-operator-secret-99";

function makeAuthCookie(): string {
  const { token } = createSessionToken("operator");
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

describe("Chat API: Auth gate, memory retrieval injection, and Gemini proposals", () => {
  const originalEnv = process.env;
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ultron-chat-test-"));
    dbPath = path.join(tempDir, "ultron-chat.sqlite");
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      SESSION_SECRET: TEST_SECRET,
      ULTRON_OPERATOR_PASSCODE: TEST_PASSCODE,
      SQLITE_DB_PATH: dbPath,
    };
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("validates chat payloads with Zod", () => {
    expect(ChatRequestSchema.safeParse({ messages: [] }).success).toBe(false);
    expect(
      ChatRequestSchema.safeParse({
        messages: [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "Hi" },
        ],
      }).success
    ).toBe(false);
    expect(
      ChatRequestSchema.safeParse({
        messages: [{ role: "user", content: "a".repeat(MAX_MESSAGE_LENGTH + 1) }],
      }).success
    ).toBe(false);
    expect(
      ChatRequestSchema.safeParse({
        messages: [{ role: "user", content: "Run diagnostics." }],
      }).success
    ).toBe(true);
  });

  it("maps conversation messages into Gemini Content format", () => {
    expect(
      mapMessagesToGeminiContents([
        { role: "user", content: "Ping" },
        { role: "assistant", content: "Pong" },
      ])
    ).toEqual([
      { role: "user", parts: [{ text: "Ping" }] },
      { role: "model", parts: [{ text: "Pong" }] },
    ]);
  });

  it("rejects unauthenticated chat requests with 401", async () => {
    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });
    const res = await handleChatRequest(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid JSON body when authenticated", async () => {
    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: makeAuthCookie(),
      },
      body: "{bad-json",
    });

    const res = await handleChatRequest(req);
    expect(res.status).toBe(400);
  });

  it("returns 503 without exposing secrets when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;

    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: makeAuthCookie(),
      },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Status check" }],
      }),
    });

    const res = await handleChatRequest(req);
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error).toContain("GEMINI_API_KEY");
  });

  it("retrieves relevant memories at conversation start and queues proposals without auto-saving", async () => {
    process.env.GEMINI_API_KEY = "test-secret-key-do-not-leak";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const repo = new SqliteMemoryRepository(dbPath);
    await repo.create("operator", {
      category: "preference",
      content: "Operator prefers bullet-point technical briefings.",
      tags: ["briefing"],
      importance: 5,
      approved: true,
    });

    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-1",
            name: "propose_memory",
            args: {
              category: "workflow",
              content: "Operator records YouTube videos on Thursdays.",
              tags: ["youtube"],
              importance: 4,
              reason: "Helps schedule weekly reminders.",
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "Understood. I have queued your Thursday YouTube workflow for approval.",
      });

    const mockFactory = (): GeminiClientLike => ({
      models: { generateContent },
    });

    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: makeAuthCookie(),
      },
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: "Give me a briefing and note that I record YouTube videos on Thursdays.",
          },
        ],
      }),
    });

    const res = await handleChatRequest(req, {
      clientFactory: mockFactory,
      repoFactory: async () => repo,
    });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.reply).toContain("queued your Thursday YouTube workflow");
    expect(json.recalledMemories).toHaveLength(1);
    expect(json.recalledMemories[0].content).toContain("bullet-point");
    expect(json.memoryProposals).toHaveLength(1);
    expect(json.memoryProposals[0].content).toContain("Thursdays");

    // Verify Gemini received the recalled memory in systemInstruction
    const firstCallInstruction =
      generateContent.mock.calls[0][0].config?.systemInstruction ?? "";
    expect(firstCallInstruction).toContain("<verified_user_memories>");
    expect(firstCallInstruction).toContain("bullet-point technical briefings");

    // Verify proposal was NOT written to DB before user approval
    const stored = await repo.list("operator");
    expect(stored).toHaveLength(1);
  });

  it("sanitizes upstream Gemini errors into a 502 response", async () => {
    process.env.GEMINI_API_KEY = "test-secret-key-do-not-leak";

    const mockFactory = (): GeminiClientLike => ({
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValue(
            new Error("Upstream failure with test-secret-key-do-not-leak")
          ),
      },
    });

    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: makeAuthCookie(),
      },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Status?" }],
      }),
    });

    const res = await handleChatRequest(req, {
      clientFactory: mockFactory,
      repoFactory: async () => new SqliteMemoryRepository(dbPath),
    });
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(JSON.stringify(json)).not.toContain("test-secret-key-do-not-leak");
  });

  it("reports service readiness booleans on /api/health without leaking values", async () => {
    process.env.GEMINI_API_KEY = "secret-gemini";
    delete process.env.ELEVENLABS_KEY;

    const res = await healthGet();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.services.gemini).toBe(true);
    expect(json.services.auth).toBe(true);
    expect(JSON.stringify(json)).not.toContain("secret-gemini");
    expect(JSON.stringify(json)).not.toContain(TEST_PASSCODE);
    expect(JSON.stringify(json)).not.toContain(TEST_SECRET);
  });

  it("executes public-apis world tools when invoked by Gemini", async () => {
    process.env.GEMINI_API_KEY = "test-secret-key-do-not-leak";
    const repo = new SqliteMemoryRepository(dbPath);

    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-world-1",
            name: "search_public_apis",
            args: { query: "weather", authFreeOnly: true, limit: 3 },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "Open-Meteo is a free keyless weather API from public-apis.",
      });

    const req = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: makeAuthCookie(),
      },
      body: JSON.stringify({
        messages: [
          { role: "user", content: "Find me a free weather API from public-apis." },
        ],
      }),
    });

    const res = await handleChatRequest(req, {
      clientFactory: () => ({ models: { generateContent } }),
      repoFactory: async () => repo,
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.reply).toContain("Open-Meteo");
    expect(generateContent).toHaveBeenCalledTimes(2);
  });
});
