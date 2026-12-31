import { createCipheriv, createDecipheriv, randomBytes, type CipherGCMTypes } from "node:crypto";

/**
 * AES-256-GCM encryption for secrets at rest (per-agent API keys).
 *
 * Key material comes from APP_ENCRYPTION_KEY: a 32-byte base64 string
 * (generate with `npm run keys:generate`). The key is read lazily at
 * call time so tests can set/rotate it programmatically.
 *
 * Token format: v1.<iv base64>.<ciphertext base64>.<authTag base64>
 */

const ALGO: CipherGCMTypes = "aes-256-gcm";
const IV_BYTES = 12;
const TOKEN_PREFIX = "v1";

export class EncryptionKeyMissingError extends Error {
  constructor() {
    super(
      "APP_ENCRYPTION_KEY is not set. AgentHarbor cannot encrypt or decrypt stored secrets. " +
        "Generate a key with `npm run keys:generate` and add it to your environment " +
        "(.env locally, or the Vercel dashboard in production).",
    );
    this.name = "EncryptionKeyMissingError";
  }
}

function getKey(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY?.trim();
  if (!raw) throw new EncryptionKeyMissingError();
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(
      `APP_ENCRYPTION_KEY must decode to exactly 32 bytes (got ${key.length}). ` +
        "Generate a valid key with `npm run keys:generate`.",
    );
  }
  return key;
}

export function encrypt(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [TOKEN_PREFIX, iv.toString("base64"), ciphertext.toString("base64"), tag.toString("base64")].join(".");
}

export function decrypt(token: string): string {
  const key = getKey();
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== TOKEN_PREFIX) {
    throw new Error("Malformed ciphertext: expected v1.<iv>.<ciphertext>.<tag> format.");
  }
  const [, ivB64, dataB64, tagB64] = parts;
  try {
    const decipher = createDecipheriv(ALGO, key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error(
      "Decryption failed: wrong APP_ENCRYPTION_KEY or tampered ciphertext. " +
        "The data cannot be recovered with the current key.",
    );
  }
}
