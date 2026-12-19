import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  getMfaEncryptionKey,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "./crypto.js";

describe("crypto F8", () => {
  it("menurunkan kunci dari hex, base64 32 byte, atau passphrase; kosong fail-closed", () => {
    const raw = randomBytes(32);
    expect(getMfaEncryptionKey(raw.toString("hex"))).toHaveLength(32);
    expect(getMfaEncryptionKey(raw.toString("base64"))).toHaveLength(32);
    expect(getMfaEncryptionKey("passphrase-yang-cukup-panjang")).toHaveLength(32);
    expect(() => getMfaEncryptionKey("")).toThrow(/MFA_ENCRYPTION_KEY/);
    expect(() => getMfaEncryptionKey("pendek")).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it("AES-GCM TOTP roundtrip; format salah/kunci beda gagal", () => {
    const material = randomBytes(32).toString("hex");
    const secret = "JBSWY3DPEHPK3PXP";
    const encrypted = encryptTotpSecret(secret, material);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted, material)).toBe(secret);
    expect(() => decryptTotpSecret("bukan-format", material)).toThrow();
    expect(() => decryptTotpSecret(encrypted, randomBytes(32).toString("hex"))).toThrow();
  });

  it("password scrypt: hash asli valid, placeholder lama selalu gagal", async () => {
    const hash = await hashPassword("KataSandiUji123!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("KataSandiUji123!", hash)).toBe(true);
    expect(await verifyPassword("salah", hash)).toBe(false);
    expect(await verifyPassword("apa pun", "synthetic-demo-only-bukan-hash")).toBe(
      false,
    );
    expect(await verifyPassword("apa pun", "scrypt$x$y$z$q$w")).toBe(false);
  });

  it("sha256Hex deterministik", () => {
    expect(sha256Hex("abc")).toBe(sha256Hex("abc"));
    expect(sha256Hex("abc")).not.toBe(sha256Hex("abd"));
  });
});
