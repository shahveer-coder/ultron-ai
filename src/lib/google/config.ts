import { MissingEnvError } from "@/lib/env";

/**
 * Scopes requested when the operator links their Google account.
 * Read-only YouTube access plus Calendar event read/write.
 */
export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "openid",
  "email",
] as const;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export function getGoogleConfig(): GoogleConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new MissingEnvError("GOOGLE_CLIENT_ID");
  }

  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientSecret) {
    throw new MissingEnvError("GOOGLE_CLIENT_SECRET");
  }

  return { clientId, clientSecret };
}

export function isGoogleConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

/**
 * Redirect URI must exactly match one registered in the Google Cloud console.
 * Prefer GOOGLE_REDIRECT_URI when set, otherwise derive it from the request origin.
 */
export function resolveRedirectUri(requestOrigin: string): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) {
    return configured;
  }

  return new URL("/api/auth/google/callback", requestOrigin).toString();
}

export function getDefaultTimeZone(): string {
  return process.env.ULTRON_TIMEZONE?.trim() || "Asia/Kolkata";
}
