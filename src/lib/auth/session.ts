import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSecurityConfig, isProductionEnv } from "@/lib/env";
import { decryptPayload, encryptPayload } from "@/lib/auth/crypto";

export const SESSION_COOKIE_NAME = "ultron_session";
export const OPERATOR_USER_ID = "operator";

export interface SessionTokenPayload {
  sub: string;
  iat: number;
  exp: number;
  jti: string;
}

export interface AuthenticatedSession {
  userId: string;
  issuedAt: string;
  expiresAt: string;
}

export class UnauthorizedError extends Error {
  constructor(message = "Operator authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;

  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) {
      map.set(name, decodeURIComponent(value));
    }
  }
  return map;
}

export function createSessionToken(
  userId = OPERATOR_USER_ID,
  nowMs = Date.now()
): { token: string; ttlSeconds: number; expiresAt: string } {
  const { sessionSecret, sessionTtlSeconds } = getSecurityConfig();
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + sessionTtlSeconds;

  const payload: SessionTokenPayload = {
    sub: userId,
    iat,
    exp,
    jti: crypto.randomUUID(),
  };

  return {
    token: encryptPayload(payload, sessionSecret),
    ttlSeconds: sessionTtlSeconds,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifySessionToken(
  token: string,
  nowMs = Date.now()
): AuthenticatedSession | null {
  const { sessionSecret } = getSecurityConfig();
  const decoded = decryptPayload<SessionTokenPayload>(token, sessionSecret);

  if (
    !decoded ||
    typeof decoded.sub !== "string" ||
    !decoded.sub ||
    typeof decoded.iat !== "number" ||
    typeof decoded.exp !== "number"
  ) {
    return null;
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (decoded.exp <= nowSec || decoded.iat > nowSec + 60) {
    return null;
  }

  return {
    userId: decoded.sub,
    issuedAt: new Date(decoded.iat * 1000).toISOString(),
    expiresAt: new Date(decoded.exp * 1000).toISOString(),
  };
}

export function getSessionFromRequest(
  request: Request,
  nowMs = Date.now()
): AuthenticatedSession | null {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  if (!rawToken) {
    return null;
  }
  return verifySessionToken(rawToken, nowMs);
}

export function requireOperatorSession(
  request: Request,
  nowMs = Date.now()
): AuthenticatedSession {
  const session = getSessionFromRequest(request, nowMs);
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  ttlSeconds: number
): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionEnv(),
    path: "/",
    maxAge: ttlSeconds,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionEnv(),
    path: "/",
    maxAge: 0,
  });
}
