import { NextResponse } from "next/server";
import { InvalidEnvError, MissingEnvError } from "@/lib/env";
import { requireOperatorSession, UnauthorizedError } from "@/lib/auth/session";
import { getGoogleConfig, isGoogleConfigured, resolveRedirectUri } from "@/lib/google/config";
import {
  buildGoogleAuthUrl,
  consumeOAuthState,
  createOAuthState,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  GoogleOAuthError,
} from "@/lib/google/oauth";
import {
  disconnectGoogle,
  getGoogleConnectionStatus,
} from "@/lib/google/api";
import { getGoogleTokens, saveGoogleTokens } from "@/lib/google/tokenStore";

function errorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof MissingEnvError || error instanceof InvalidEnvError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  return NextResponse.json(
    { error: "Google integration request failed." },
    { status: 500 }
  );
}

/**
 * Google validates client_id and redirect_uri before showing the consent page.
 * Detect configuration errors early so the operator sees a clear HUD notice
 * instead of a dead Google error page.
 */
async function detectGoogleAuthConfigError(
  authUrl: string
): Promise<string | null> {
  try {
    const response = await fetch(authUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      headers: { "User-Agent": "ULTRON-AI/1.0" },
      cache: "no-store",
    });
    const location = response.headers.get("location") ?? "";
    if (!location.includes("/signin/oauth/error")) {
      return null;
    }
    const authError = /[?&]authError=([^&]+)/.exec(location)?.[1];
    if (authError) {
      try {
        const decoded = Buffer.from(authError, "base64url").toString("utf8");
        if (decoded.includes("redirect_uri_mismatch")) {
          return "redirect_uri_mismatch";
        }
        if (decoded.includes("invalid_client")) {
          return "invalid_client";
        }
      } catch {
        // Fall through to the generic client configuration reason.
      }
    }
    return "oauth_client_config";
  } catch {
    return null;
  }
}

export async function handleGoogleStart(request: Request): Promise<Response> {
  try {
    const session = requireOperatorSession(request);
    getGoogleConfig();

    const origin = new URL(request.url).origin;
    const redirectUri = resolveRedirectUri(origin);
    const state = createOAuthState(session.userId, origin, redirectUri);
    const authUrl = buildGoogleAuthUrl({ state, redirectUri });

    const configError = await detectGoogleAuthConfigError(authUrl);
    if (configError) {
      return NextResponse.redirect(
        new URL(`/?google=error&reason=${configError}`, origin),
        307
      );
    }

    return NextResponse.redirect(authUrl, 307);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.redirect(
        new URL("/?google=error&reason=session_required", new URL(request.url).origin),
        307
      );
    }
    return errorResponse(error);
  }
}

export async function handleGoogleCallback(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const oauthError = url.searchParams.get("error");
  const pending = consumeOAuthState(state);
  const returnOrigin = pending?.returnOrigin ?? url.origin;

  if (oauthError) {
    return NextResponse.redirect(
      new URL(
        `/?google=error&reason=${encodeURIComponent(oauthError)}`,
        returnOrigin
      ),
      307
    );
  }

  if (!pending || !code) {
    return NextResponse.redirect(
      new URL("/?google=error&reason=invalid_state", returnOrigin),
      307
    );
  }

  try {
    const tokens = await exchangeGoogleCode(code, pending.redirectUri);
    const { email } = await fetchGoogleUserInfo(tokens.access_token);

    await saveGoogleTokens({
      userId: pending.userId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: new Date(
        Date.now() + (tokens.expires_in ?? 3600) * 1000
      ).toISOString(),
      scope: tokens.scope ?? "",
      email,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.redirect(
      new URL("/?google=connected", returnOrigin),
      307
    );
  } catch (error) {
    const reason =
      error instanceof GoogleOAuthError ? "oauth_failed" : "exchange_failed";
    return NextResponse.redirect(
      new URL(`/?google=error&reason=${reason}`, returnOrigin),
      307
    );
  }
}

export async function handleGoogleStatus(request: Request): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);
    const configured = isGoogleConfigured();
    const redirectUri = resolveRedirectUri(new URL(request.url).origin);

    if (!configured) {
      return NextResponse.json(
        {
          configured: false,
          connected: false,
          email: null,
          scopes: [],
          connectedAt: null,
          redirectUri,
        },
        { status: 200 }
      );
    }

    const status = await getGoogleConnectionStatus(session.userId);
    return NextResponse.json(
      { ...status, configured, redirectUri },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleGoogleDisconnect(request: Request): Promise<NextResponse> {
  try {
    const session = requireOperatorSession(request);

    const existing = await getGoogleTokens(session.userId);
    if (existing) {
      await disconnectGoogle(session.userId);
    }

    return NextResponse.json(
      { connected: false, email: null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
