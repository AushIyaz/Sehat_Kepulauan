import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP RFC 6238 (SHA-1, 6 digit, periode 30 detik) dengan modul
 * bawaan Node — tanpa dependency baru. Secret disimpan base32.
 */
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_SECONDS = 30;

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(secret: string): Buffer {
  const cleaned = secret.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Secret TOTP base32 tidak valid.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(at: Date = new Date()): number {
  return Math.floor(at.getTime() / 1000 / TOTP_STEP_SECONDS);
}

/** Kode 6 digit untuk satu time-step eksplisit. */
export function totpCodeAt(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = (hash[hash.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hash[offset] ?? 0) & 0x7f) << 24) |
    (((hash[offset + 1] ?? 0) & 0xff) << 16) |
    (((hash[offset + 2] ?? 0) & 0xff) << 8) |
    ((hash[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

export function currentTotpCode(secretBase32: string, at: Date = new Date()): string {
  return totpCodeAt(secretBase32, totpStep(at));
}

/**
 * Cari time-step yang cocok dengan toleransi ±1 step.
 * Urutan cocok: step berjalan, lalu sebelumnya, lalu berikutnya —
 * pemanggil wajib menolak step <= step terakhir yang terverifikasi
 * (anti-replay), bukan fungsi ini yang memutuskan.
 */
export function findTotpStep(
  secretBase32: string,
  code: string,
  at: Date = new Date(),
): number | null {
  if (!/^[0-9]{6}$/.test(code)) return null;
  const current = totpStep(at);
  const candidates = [current, current - 1, current + 1];
  for (const step of candidates) {
    if (step < 0) continue;
    const expected = totpCodeAt(secretBase32, step);
    const a = Buffer.from(expected);
    const b = Buffer.from(code);
    if (a.length === b.length && timingSafeEqual(a, b)) return step;
  }
  return null;
}

export function buildOtpauthUrl(username: string, secretBase32: string): string {
  const account = encodeURIComponent(`SehatKepulauan:${username}`);
  return `otpauth://totp/${account}?secret=${secretBase32}&issuer=SehatKepulauan&algorithm=SHA1&digits=6&period=30`;
}

/** Normalisasi recovery code: buang pemisah, huruf besar. */
export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase();
}

/** Recovery code acak sekali pakai (ditampilkan plaintext hanya sekali). */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const hex = randomBytes(10).toString("hex").toUpperCase(); // 20 karakter
    const groups = hex.match(/.{4}/g) ?? [hex];
    codes.push(groups.join("-"));
  }
  return codes;
}
