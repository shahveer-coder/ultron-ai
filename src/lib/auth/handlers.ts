import { NextResponse } from "next/server";
import {
  getSecurityConfig,
  InvalidEnvError,
  MissingEnvError,
} from "@/lib/env";
import { verifyOperatorPasscode } from "@/lib/auth/crypto";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  getClientRateLimitKey,
  recordFailedLoginAttempt,
} from "@/lib/auth/rateLimit";
import {
  attachSessionCookie,
  clearSessionCookie,
  createSessionToken,
  getSessionFromRequest,
  OPERATOR_USER_ID,
} from "@/lib/auth/session";
import { LoginRequestSchema } from "@/lib/validation/auth";

export async function handleLoginRequest(
  request: Request
): Promise<NextResponse> {
  const rateKey = getClientRateLimitKey(request);
  const rateDecision = checkLoginRateLimit(rateKey);
  if (!rateDecision.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed login attempts. Try again in ${rateDecision.retryAfterSeconds} seconds.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rateDecision.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = LoginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  let securityConfig: ReturnType<typeof getSecurityConfig>;
  try {
    securityConfig = getSecurityConfig();
  } catch (error) {
    if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
      return NextResponse.json(
        { error: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Authentication service unavailable." },
      { status: 503 }
    );
  }

  const valid = verifyOperatorPasscode(
    parsed.data.passcode,
    securityConfig.operatorPasscode
  );

  if (!valid) {
    recordFailedLoginAttempt(rateKey);
    const updated = checkLoginRateLimit(rateKey);
    return NextResponse.json(
      {
        error: "Invalid operator passcode.",
        remainingAttempts: updated.remaining,
      },
      { status: 401 }
    );
  }

  clearLoginRateLimit(rateKey);
  const { token, ttlSeconds, expiresAt } = createSessionToken(OPERATOR_USER_ID);
  const response = NextResponse.json(
    {
      authenticated: true,
      userId: OPERATOR_USER_ID,
      expiresAt,
    },
    { status: 200 }
  );

  attachSessionCookie(response, token, ttlSeconds);
  return response;
}

export async function handleLogoutRequest(): Promise<NextResponse> {
  const response = NextResponse.json(
    { authenticated: false },
    { status: 200 }
  );
  clearSessionCookie(response);
  return response;
}

export async function handleSessionRequest(
  request: Request
): Promise<NextResponse> {
  try {
    getSecurityConfig();
  } catch (error) {
    if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
      return NextResponse.json(
        {
          authenticated: false,
          configured: false,
          error: error.message,
        },
        { status: 200 }
      );
    }
  }

  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json(
      {
        authenticated: false,
        configured: true,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      configured: true,
      userId: session.userId,
      issuedAt: session.issuedAt,
      expiresAt: session.expiresAt,
    },
    { status: 200 }
  );
}
