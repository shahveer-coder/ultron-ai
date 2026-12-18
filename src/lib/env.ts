/**
 * Server-side environment accessors & production fail-safe checks.
 * Never import this module from client components.
 */

export class MissingEnvError extends Error {
  readonly envKey: string;

  constructor(envKey: string) {
    super(`Required server environment variable "${envKey}" is not configured.`);
    this.name = "MissingEnvError";
    this.envKey = envKey;
  }
}

export class InvalidEnvError extends Error {
  readonly envKey: string;

  constructor(envKey: string, reason: string) {
    super(`Invalid configuration for "${envKey}": ${reason}`);
    this.name = "InvalidEnvError";
    this.envKey = envKey;
  }
}

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getGeminiConfig(): { apiKey: string; model: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new MissingEnvError("GEMINI_API_KEY");
  }

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash";
  return { apiKey, model };
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

export function getGroqConfig(): { apiKey: string; model: string } {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new MissingEnvError("GROQ_API_KEY");
  }

  const model = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
  return { apiKey, model };
}

/**
 * Default voice: "Jessica" — a warm, cute female stock voice.
 * Works on the ElevenLabs free plan and speaks Urdu via eleven_multilingual_v2.
 */
export const DEFAULT_ELEVENLABS_VOICE_ID = "cgSgspJ2msm6clMCkdW9";

export function getElevenLabsConfig(): {
  apiKey: string;
  voiceId: string;
  modelId: string;
} {
  const apiKey = process.env.ELEVENLABS_KEY?.trim();
  if (!apiKey) {
    throw new MissingEnvError("ELEVENLABS_KEY");
  }

  const voiceId = process.env.VOICE_ID?.trim() || DEFAULT_ELEVENLABS_VOICE_ID;

  const modelId =
    process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_multilingual_v2";
  return { apiKey, voiceId, modelId };
}

export function getSecurityConfig(): {
  operatorPasscode: string;
  sessionSecret: string;
  sessionTtlSeconds: number;
} {
  const operatorPasscode = process.env.ULTRON_OPERATOR_PASSCODE?.trim();
  if (!operatorPasscode) {
    throw new MissingEnvError("ULTRON_OPERATOR_PASSCODE");
  }
  if (operatorPasscode.length < 8) {
    throw new InvalidEnvError(
      "ULTRON_OPERATOR_PASSCODE",
      "must be at least 8 characters long."
    );
  }

  const sessionSecret = process.env.SESSION_SECRET?.trim();
  if (!sessionSecret) {
    throw new MissingEnvError("SESSION_SECRET");
  }
  if (sessionSecret.length < 32) {
    throw new InvalidEnvError(
      "SESSION_SECRET",
      "must be at least 32 characters long for AES-256-GCM key derivation."
    );
  }

  const rawTtl = process.env.SESSION_TTL_SECONDS?.trim();
  const parsedTtl = rawTtl ? Number(rawTtl) : 43200; // 12 hours default
  if (!Number.isFinite(parsedTtl) || parsedTtl < 300 || parsedTtl > 604800) {
    throw new InvalidEnvError(
      "SESSION_TTL_SECONDS",
      "must be between 300 (5m) and 604800 (7d) seconds."
    );
  }

  return {
    operatorPasscode,
    sessionSecret,
    sessionTtlSeconds: Math.floor(parsedTtl),
  };
}

export type DatabaseConfig =
  | {
      mode: "postgres";
      databaseUrl: string;
      ssl: boolean;
    }
  | {
      mode: "sqlite";
      filePath: string;
    };

export function getDatabaseConfig(): DatabaseConfig {
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const sslEnv = process.env.DATABASE_SSL?.trim().toLowerCase();
    const ssl =
      sslEnv === "true" ||
      sslEnv === "require" ||
      (sslEnv !== "false" &&
        (isProductionEnv() || databaseUrl.includes("sslmode=require")));

    return {
      mode: "postgres",
      databaseUrl,
      ssl,
    };
  }

  // Production must fail safely rather than writing to ephemeral filesystem storage.
  if (isProductionEnv()) {
    throw new MissingEnvError("DATABASE_URL");
  }

  return {
    mode: "sqlite",
    filePath: process.env.SQLITE_DB_PATH?.trim() || "./data/ultron.sqlite",
  };
}

export function getServiceReadiness() {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
  const hasAuthSecrets = Boolean(
    process.env.ULTRON_OPERATOR_PASSCODE?.trim() &&
      (process.env.SESSION_SECRET?.trim()?.length ?? 0) >= 32
  );

  const groqReady = Boolean(process.env.GROQ_API_KEY?.trim());
  const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());

  return {
    gemini: geminiReady,
    groq: groqReady,
    aiProvider: groqReady ? "groq" : geminiReady ? "gemini" : "none",
    auth: hasAuthSecrets,
    database: isProductionEnv() ? hasDatabaseUrl : true,
    databaseEngine: hasDatabaseUrl
      ? "postgres"
      : isProductionEnv()
        ? "unconfigured"
        : "sqlite-dev",
    elevenlabs: Boolean(process.env.ELEVENLABS_KEY?.trim()),
    googleOAuth: Boolean(
      process.env.GOOGLE_CLIENT_ID?.trim() &&
        process.env.GOOGLE_CLIENT_SECRET?.trim() &&
        process.env.SESSION_SECRET?.trim()
    ),
  };
}
