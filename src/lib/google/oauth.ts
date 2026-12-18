import crypto from "node:crypto";
import { getGoogleConfig, GOOGLE_OAUTH_SCOPES } from "@/lib/google/config";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v3/userinfo";

const STATE_TTL_MS = 10 * 60 * 1000;

export interface PendingOAuthState {
  userId: string;
  returnOrigin: string;
  redirectUri: string;
  expiresAt: number;
}

const globalForState = globalThis as unknown as {
  __ultronGoogleStates?: Map<string, PendingOAuthState>;
};

function stateStore(): Map<string, PendingOAuthState> {
  if (!globalForState.__ultronGoogleStates) {
    globalForState.__ultronGoogleStates = new Map();
  }
  return globalForState.__ultronGoogleStates;
}

export function createOAuthState(
  userId: string,
  returnOrigin: string,
  redirectUri: string
): string {
  const store = stateStore();
  const now = Date.now();

  for (const [key, value] of store) {
    if (value.expiresAt <= now) {
      store.delete(key);
    }
  }

  const state = crypto.randomBytes(32).toString("hex");
  store.set(state, {
    userId,
    returnOrigin,
    redirectUri,
    expiresAt: now + STATE_TTL_MS,
  });
  return state;
}

export function consumeOAuthState(state: string | null): PendingOAuthState | null {
  if (!state) return null;
  const store = stateStore();
  const pending = store.get(state);
  if (!pending) return null;
  store.delete(state);
  if (pending.expiresAt <= Date.now()) {
    return null;
  }
  return pending;
}

export function buildGoogleAuthUrl(params: {
  state: string;
  redirectUri: string;
}): string {
  const { clientId } = getGoogleConfig();
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  id_token?: string;
}

export class GoogleOAuthError extends Error {
  constructor(message = "Google authorization failed.") {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

async function postForm(
  endpoint: string,
  body: Record<string, string>
): Promise<Response> {
  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string
): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = getGoogleConfig();
  const response = await postForm(GOOGLE_TOKEN_ENDPOINT, {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      "Google rejected the authorization code. Try connecting again."
    );
  }

  const data = (await response.json()) as GoogleTokenResponse;
  if (!data.access_token) {
    throw new GoogleOAuthError("Google did not return an access token.");
  }
  return data;
}

export async function refreshGoogleAccessToken(
  refreshToken: string
): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = getGoogleConfig();
  const response = await postForm(GOOGLE_TOKEN_ENDPOINT, {
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      "Google session expired. Reconnect your Google account from the HUD."
    );
  }

  const data = (await response.json()) as GoogleTokenResponse;
  if (!data.access_token) {
    throw new GoogleOAuthError("Google did not return a refreshed access token.");
  }
  return data;
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  email: string | null;
}> {
  try {
    const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!response.ok) {
      return { email: null };
    }
    const data = (await response.json()) as { email?: string };
    return { email: typeof data.email === "string" ? data.email : null };
  } catch {
    return { email: null };
  }
}

export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await postForm(GOOGLE_REVOKE_ENDPOINT, { token });
  } catch {
    // Best-effort revocation: local credentials are deleted regardless.
  }
}
