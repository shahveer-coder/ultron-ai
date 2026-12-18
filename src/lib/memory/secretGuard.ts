export class SecretViolationError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(
      `Memory rejected by security policy: ${reason}. Never store passwords, API keys, or authentication tokens in memory.`
    );
    this.name = "SecretViolationError";
    this.reason = reason;
  }
}

interface SecretRule {
  reason: string;
  pattern: RegExp;
}

const SECRET_RULES: SecretRule[] = [
  {
    reason: "Private cryptographic key block detected",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  },
  {
    reason: "Known API key prefix detected",
    pattern:
      /\b(?:sk_live_|sk_test_|sk-[a-zA-Z0-9_-]{16,}|sk_[a-f0-9]{24,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[0-9A-Za-z]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|ya29\.[0-9A-Za-z_-]{15,})\b/,
  },
  {
    reason: "JWT or bearer authentication token detected",
    pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/,
  },
  {
    reason: "Database connection string with embedded password detected",
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@/i,
  },
  {
    reason: "Environment secret or credential assignment detected",
    pattern:
      /\b(?:GEMINI_API_KEY|ELEVENLABS_KEY|SESSION_SECRET|ULTRON_OPERATOR_PASSCODE|DATABASE_URL|GOOGLE_CLIENT_SECRET|API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|CLIENT_SECRET|PASSWORD|PASSCODE)\s*(?:=|:)\s*\S{4,}/i,
  },
  {
    reason: "Explicit password, passcode, or token value detected",
    pattern:
      /\b(?:password|passcode|pin\s*code|secret\s*key|api\s*key|auth\s*token|access\s*token|refresh\s*token)\s+(?:is|=|:)\s*["'`]?[^\s"'`]{4,}/i,
  },
];

export function detectSecretViolation(text: string): string | null {
  for (const rule of SECRET_RULES) {
    if (rule.pattern.test(text)) {
      return rule.reason;
    }
  }
  return null;
}

export function assertNoSecrets(content: string, tags: string[] = []): void {
  const contentViolation = detectSecretViolation(content);
  if (contentViolation) {
    throw new SecretViolationError(contentViolation);
  }

  for (const tag of tags) {
    const tagViolation = detectSecretViolation(tag);
    if (tagViolation) {
      throw new SecretViolationError(tagViolation);
    }
  }
}
