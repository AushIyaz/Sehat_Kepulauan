import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { env } from "../../config/env.js";
import { ApiError } from "../../middleware/errorHandler.js";

/**
 * Utilitas kripto F8 — hanya modul bawaan Node 22 (`node:crypto`),
 * tanpa dependency baru.
 */

const scryptAsync = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options?: { N?: number; r?: number; p?: number; maxmem?: number },
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

/** Hash password format `scrypt$N$r$p$<salt b64>$<hash b64>` (untuk user beneran di DB). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    "scrypt",
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64"),
    derived.toString("base64"),
  ].join("$");
}

/**
 * Verifikasi password. Format selain scrypt di atas (termasuk placeholder
 * dummy seed Gate 0) selalu gagal — tidak ada fallback yang menerima.
 */
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }
  const salt = Buffer.from(parts[4] ?? "", "base64");
  const expected = Buffer.from(parts[5] ?? "", "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = await scryptAsync(password, salt, expected.length, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });
  return (
    derived.length === expected.length &&
    timingSafeEqual(derived, expected)
  );
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * Turunkan kunci AES-256 dari `MFA_ENCRYPTION_KEY`:
 * hex 64 karakter -> 32 byte mentah; base64 32 byte -> mentah;
 * passphrase lain -> SHA-256(passphrase). Fail-closed bila kosong/pendek.
 */
export function getMfaEncryptionKey(
  keyMaterial: string | undefined = env.MFA_ENCRYPTION_KEY,
): Buffer {
  if (!keyMaterial || keyMaterial.length < 16) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "Konfigurasi MFA_ENCRYPTION_KEY belum lengkap.",
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(keyMaterial)) {
    return Buffer.from(keyMaterial, "hex");
  }
  const asBase64 = Buffer.from(keyMaterial, "base64");
  if (
    asBase64.length === 32 &&
    asBase64.toString("base64").replace(/=+$/, "") ===
      keyMaterial.replace(/=+$/, "")
  ) {
    return asBase64;
  }
  return createHash("sha256").update(keyMaterial).digest();
}

/** Enkripsi secret TOTP at-rest: `v1:<iv>:<tag>:<ciphertext>` (base64url). */
export function encryptTotpSecret(
  plaintext: string,
  keyMaterial?: string,
): string {
  const key = getMfaEncryptionKey(keyMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}

export function decryptTotpSecret(
  stored: string,
  keyMaterial?: string,
): string {
  const key = getMfaEncryptionKey(keyMaterial);
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Format secret TOTP terenkripsi tidak valid.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(parts[1] ?? "", "base64url"),
  );
  decipher.setAuthTag(Buffer.from(parts[2] ?? "", "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(parts[3] ?? "", "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
