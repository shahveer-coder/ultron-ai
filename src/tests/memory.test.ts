import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  handleCreateMemory,
  handleDeleteMemory,
  handleListMemories,
  handleUpdateMemory,
} from "@/lib/memory/handlers";
import { assertNoSecrets, SecretViolationError } from "@/lib/memory/secretGuard";
import { SqliteMemoryRepository } from "@/lib/memory/sqliteStore";
import type { MemoryRepository } from "@/lib/memory/types";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_PASSCODE = "ultron-operator-secret-99";

function makeAuthCookie(): string {
  const { token } = createSessionToken("operator");
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

describe("Persistent memory, SQLite fallback, Secret Guard, and CRUD APIs", () => {
  const originalEnv = process.env;
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ultron-mem-test-"));
    dbPath = path.join(tempDir, "ultron-test.sqlite");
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
    vi.unstubAllEnvs();
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("blocks unauthenticated access to all memory endpoints (401)", async () => {
    const repoFactory = async () => new SqliteMemoryRepository(dbPath);

    const listRes = await handleListMemories(
      new Request("http://localhost:3000/api/memories"),
      repoFactory
    );
    expect(listRes.status).toBe(401);

    const createRes = await handleCreateMemory(
      new Request("http://localhost:3000/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "preference",
          content: "Prefers concise summaries.",
          approved: true,
        }),
      }),
      repoFactory
    );
    expect(createRes.status).toBe(401);

    const id = "11111111-1111-4111-8111-111111111111";
    const patchRes = await handleUpdateMemory(
      new Request(`http://localhost:3000/api/memories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Updated" }),
      }),
      id,
      repoFactory
    );
    expect(patchRes.status).toBe(401);

    const delRes = await handleDeleteMemory(
      new Request(`http://localhost:3000/api/memories/${id}`, {
        method: "DELETE",
      }),
      id,
      repoFactory
    );
    expect(delRes.status).toBe(401);
  });

  it("rejects passwords, API keys, JWTs, and tokens via Secret Guard", async () => {
    const dangerousPayloads = [
      "My password is SuperSecretPassword123!",
      "Gemini key AIzaSyD1234567890abcdefghijklmno",
      "ElevenLabs sk_283c32e75e8e764a76daba98a80789a165a257c9cfa1c97e",
      "Authorization Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.signature123",
      "postgresql://admin:secretpass@db.example.com:5432/ultron",
    ];

    for (const badContent of dangerousPayloads) {
      expect(() => assertNoSecrets(badContent)).toThrow(SecretViolationError);

      const res = await handleCreateMemory(
        new Request("http://localhost:3000/api/memories", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            cookie: makeAuthCookie(),
          },
          body: JSON.stringify({
            category: "fact",
            content: badContent,
            approved: true,
          }),
        })
      );
      expect(res.status).toBe(422);
    }

    // Safe operational memory succeeds
    expect(() =>
      assertNoSecrets("Prefers TypeScript and concise morning briefings")
    ).not.toThrow();
  });

  it("requires explicit user approval (approved: true) before creating a memory", async () => {
    const res = await handleCreateMemory(
      new Request("http://localhost:3000/api/memories", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: makeAuthCookie(),
        },
        body: JSON.stringify({
          category: "preference",
          content: "Prefers dark mode HUD.",
          approved: false,
        }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("persists memories across simulated restarts, retrieves relevant ones, updates, and deletes", async () => {
    const cookie = makeAuthCookie();

    // 1. Create two memories via API
    const create1 = await handleCreateMemory(
      new Request("http://localhost:3000/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          category: "preference",
          content: "Operator prefers concise YouTube analytics summaries on Fridays.",
          tags: ["youtube", "briefing"],
          importance: 5,
          approved: true,
        }),
      })
    );
    expect(create1.status).toBe(201);
    const mem1 = (await create1.json()).memory;

    const create2 = await handleCreateMemory(
      new Request("http://localhost:3000/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          category: "project",
          content: "Building ULTRON assistant with Next.js and PostgreSQL.",
          tags: ["ultron", "postgres"],
          importance: 4,
          approved: true,
        }),
      })
    );
    expect(create2.status).toBe(201);

    // 2. Simulate app restart with a brand new SqliteMemoryRepository instance
    const restartedRepo = new SqliteMemoryRepository(dbPath);
    const retrievedForYoutube = await restartedRepo.retrieveRelevant(
      "operator",
      "How is my YouTube channel doing?",
      1
    );
    expect(retrievedForYoutube).toHaveLength(1);
    expect(retrievedForYoutube[0].id).toBe(mem1.id);

    // 3. List via API
    const listRes = await handleListMemories(
      new Request("http://localhost:3000/api/memories?category=preference", {
        headers: { cookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.engine).toBe("sqlite");
    expect(listJson.memories).toHaveLength(1);

    // 4. Reject secret injection during PATCH update
    const badPatch = await handleUpdateMemory(
      new Request(`http://localhost:3000/api/memories/${mem1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          content: `My API key is ${["sk", "live", "1234567890abcdef1234567890"].join("_")}`,
        }),
      }),
      mem1.id
    );
    expect(badPatch.status).toBe(422);

    // 5. Valid PATCH update
    const patchRes = await handleUpdateMemory(
      new Request(`http://localhost:3000/api/memories/${mem1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          content: "Operator prefers brief YouTube metrics every Monday morning.",
          importance: 5,
        }),
      }),
      mem1.id
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).memory;
    expect(patched.content).toContain("Monday morning");

    // 6. Delete individual memory and verify 404 on repeat delete
    const delRes = await handleDeleteMemory(
      new Request(`http://localhost:3000/api/memories/${mem1.id}`, {
        method: "DELETE",
        headers: { cookie },
      }),
      mem1.id
    );
    expect(delRes.status).toBe(200);

    const delAgain = await handleDeleteMemory(
      new Request(`http://localhost:3000/api/memories/${mem1.id}`, {
        method: "DELETE",
        headers: { cookie },
      }),
      mem1.id
    );
    expect(delAgain.status).toBe(404);
  });

  it("handles database failures cleanly with 500 and missing production DB with 503", async () => {
    const cookie = makeAuthCookie();

    const failingRepoFactory = async (): Promise<MemoryRepository> => {
      throw new Error("Simulated connection timeout");
    };

    const failRes = await handleListMemories(
      new Request("http://localhost:3000/api/memories", {
        headers: { cookie },
      }),
      failingRepoFactory
    );
    expect(failRes.status).toBe(500);

    // Production without DATABASE_URL fails safely with 503
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.DATABASE_URL;
    const prodRes = await handleListMemories(
      new Request("https://ultron.example.com/api/memories", {
        headers: { cookie },
      })
    );
    expect(prodRes.status).toBe(503);
  });
});
