import crypto from "node:crypto";

const AES_ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function deriveEncryptionKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

/**
 * Encrypts a JSON-serializable payload with AES-256-GCM.
 * Format: base64url(iv) + "." + base64url(authTag) + "." + base64url(ciphertext)
 */
export function encryptPayload(payload: object, secret: string): string {
  const key = deriveEncryptionKey(secret);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv);

  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptPayload<T>(token: string, secret: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    return null;
  }

  try {
    const key = deriveEncryptionKey(secret);
    const iv = Buffer.from(ivB64, "base64url");
    const authTag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(dataB64, "base64url");

    if (iv.length !== IV_LENGTH || authTag.length !== 16) {
      return null;
    }

    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

/**
 * Constant-time comparison of operator passcode against server-side env value.
 * Hashes both values with SHA-256 first so differing lengths do not leak timing info.
 */
export function verifyOperatorPasscode(
  candidate: string,
  expected: string
): boolean {
  const candidateDigest = crypto
    .createHash("sha256")
    .update(candidate, "utf8")
    .digest();
  const expectedDigest = crypto
    .createHash("sha256")
    .update(expected, "utf8")
    .digest();

  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}
