import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decrypt, encrypt, EncryptionKeyMissingError } from "@/lib/crypto";

const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");

describe("crypto (AES-256-GCM secrets at rest)", () => {
  beforeEach(() => {
    process.env.APP_ENCRYPTION_KEY = KEY_A;
  });

  afterEach(() => {
    delete process.env.APP_ENCRYPTION_KEY;
  });

  it("encrypt/decrypt roundtrip preserves plaintext (incl. unicode)", () => {
    const secret = "sk-test-abc123 · user@example.com 🌍";
    const token = encrypt(secret);
    expect(token.startsWith("v1.")).toBe(true);
    expect(decrypt(token)).toBe(secret);
    expect(token).not.toContain(secret);
  });

  it("produces a fresh IV each time (tokens differ for same plaintext)", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("wrong key fails to decrypt", () => {
    const token = encrypt("top secret");
    process.env.APP_ENCRYPTION_KEY = KEY_B;
    expect(() => decrypt(token)).toThrow(/Decryption failed/);
  });

  it("tampered ciphertext fails the auth tag check", () => {
    const token = encrypt("tamper me");
    const parts = token.split(".");
    const data = parts[2];
    const flipped = (data[0] === "A" ? "B" : "A") + data.slice(1);
    const tampered = [parts[0], parts[1], flipped, parts[3]].join(".");
    expect(() => decrypt(tampered)).toThrow(/Decryption failed/);
  });

  it("unset APP_ENCRYPTION_KEY throws an honest error with setup instructions", () => {
    delete process.env.APP_ENCRYPTION_KEY;
    expect(() => encrypt("x")).toThrow(EncryptionKeyMissingError);
    expect(() => encrypt("x")).toThrow(/APP_ENCRYPTION_KEY/);
    expect(() => encrypt("x")).toThrow(/keys:generate/);
    expect(() => decrypt("v1.AAAA.BBBB.CCCC")).toThrow(/APP_ENCRYPTION_KEY/);
  });

  it("malformed key length throws with guidance", () => {
    process.env.APP_ENCRYPTION_KEY = Buffer.from("too-short").toString("base64");
    expect(() => encrypt("x")).toThrow(/32 bytes/);
  });

  it("malformed token format is rejected", () => {
    expect(() => decrypt("garbage")).toThrow(/Malformed ciphertext/);
  });
});
