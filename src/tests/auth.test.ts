import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decryptPayload,
  encryptPayload,
  verifyOperatorPasscode,
} from "@/lib/auth/crypto";
import { handleLoginRequest, handleLogoutRequest, handleSessionRequest } from "@/lib/auth/handlers";
import { resetAllLoginRateLimits } from "@/lib/auth/rateLimit";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";
import { getDatabaseConfig, MissingEnvError } from "@/lib/env";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_PASSCODE = "ultron-operator-secret-99";

describe("Authentication, encrypted sessions, rate limiting, and fail-safes", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      SESSION_SECRET: TEST_SECRET,
      ULTRON_OPERATOR_PASSCODE: TEST_PASSCODE,
    };
    resetAllLoginRateLimits();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = originalEnv;
    resetAllLoginRateLimits();
  });

  it("encrypts and decrypts payloads with AES-256-GCM and rejects tampering", () => {
    const token = encryptPayload({ sub: "operator", exp: 9999999999 }, TEST_SECRET);
    const decoded = decryptPayload<{ sub: string; exp: number }>(token, TEST_SECRET);
    expect(decoded).toEqual({ sub: "operator", exp: 9999999999 });

    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
    expect(decryptPayload(tampered, TEST_SECRET)).toBeNull();
    expect(decryptPayload(token, "wrong-secret-0123456789abcdef0123456789")).toBeNull();
  });

  it("verifies operator passcode in constant time", () => {
    expect(verifyOperatorPasscode(TEST_PASSCODE, TEST_PASSCODE)).toBe(true);
    expect(verifyOperatorPasscode("wrong-pass", TEST_PASSCODE)).toBe(false);
    expect(verifyOperatorPasscode("", TEST_PASSCODE)).toBe(false);
  });

  it("rejects expired session tokens", () => {
    process.env.SESSION_TTL_SECONDS = "300";
    const now = 1_700_000_000_000;
    const { token } = createSessionToken("operator", now);

    expect(verifySessionToken(token, now + 60_000)?.userId).toBe("operator");
    expect(verifySessionToken(token, now + 301_000)).toBeNull();
  });

  it("issues HttpOnly SameSite=Lax cookie on valid login and Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@localhost:5432/ultron");

    const req = new Request("https://ultron.example.com/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({ passcode: TEST_PASSCODE }),
    });

    const res = await handleLoginRequest(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.authenticated).toBe(true);
    expect(JSON.stringify(json)).not.toContain(TEST_PASSCODE);
    expect(JSON.stringify(json)).not.toContain(TEST_SECRET);

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=lax");
    expect(setCookie).toContain("Secure");

    const sessionReq = new Request("https://ultron.example.com/api/auth/session", {
      headers: {
        cookie: setCookie.split(";")[0],
      },
    });
    const sessionRes = await handleSessionRequest(sessionReq);
    const sessionJson = await sessionRes.json();
    expect(sessionJson.authenticated).toBe(true);
    expect(sessionJson.userId).toBe("operator");
  });

  it("rate limits repeated failed login attempts with 429 and Retry-After", async () => {
    for (let i = 0; i < 5; i++) {
      const badReq = new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.7",
        },
        body: JSON.stringify({ passcode: "wrong-passcode" }),
      });
      const res = await handleLoginRequest(badReq);
      expect(res.status).toBe(401);
    }

    const blockedReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.7",
      },
      body: JSON.stringify({ passcode: TEST_PASSCODE }),
    });
    const blockedRes = await handleLoginRequest(blockedReq);
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("clears session cookie on logout", async () => {
    const res = await handleLogoutRequest();
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(setCookie).toContain("Max-Age=0");
  });

  it("fails safely in production when DATABASE_URL or auth secrets are missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.DATABASE_URL;
    expect(() => getDatabaseConfig()).toThrow(MissingEnvError);

    delete process.env.SESSION_SECRET;
    const req = new Request("https://ultron.example.com/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: TEST_PASSCODE }),
    });
    const res = await handleLoginRequest(req);
    expect(res.status).toBe(503);
  });
});
