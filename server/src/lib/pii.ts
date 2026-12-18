import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { env } from "../config/env.js";
import { ApiError } from "../middleware/errorHandler.js";

/**
 * PII Slice 2 (modul bawaan Node, tanpa dependency baru):
 * - NIK/kontak disimpan terenkripsi AES-256-GCM (`PII_ENCRYPTION_KEY`).
 * - Hash NIK HMAC-SHA256 ber-pepper (`NIK_HASH_PEPPER`) untuk dedup,
 *   sehingga NIK mentah tidak pernah bisa dicocokkan tanpa pepper.
 * Kunci TIDAK pernah di-hardcode dan fail-closed bila kosong.
 */

function keyToBuffer(material: string | undefined, envName: string): Buffer {
  if (!material || material.length < 16) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      `Konfigurasi ${envName} belum lengkap; isi dari secret manager (jangan commit).`,
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(material)) return Buffer.from(material, "hex");
  const asBase64 = Buffer.from(material, "base64");
  if (
    asBase64.length === 32 &&
    asBase64.toString("base64").replace(/=+$/, "") ===
      material.replace(/=+$/, "")
  ) {
    return asBase64;
  }
  return createHash("sha256").update(material).digest();
}

export function getPiiEncryptionKey(
  material: string | undefined = env.PII_ENCRYPTION_KEY,
): Buffer {
  return keyToBuffer(material, "PII_ENCRYPTION_KEY");
}

export function getNikPepper(
  material: string | undefined = env.NIK_HASH_PEPPER,
): string {
  if (!material || material.length < 16) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "Konfigurasi NIK_HASH_PEPPER belum lengkap; isi dari secret manager (jangan commit).",
    );
  }
  return material;
}

export function normalizeNik(nik: string): string {
  return nik.replace(/\D/g, "");
}

/** Hash NIK deterministik untuk pencocokan dua faktor (tanpa menyimpan NIK). */
export function hashNik(
  nik: string,
  pepper: string = getNikPepper(),
): string {
  return createHmac("sha256", pepper)
    .update(normalizeNik(nik))
    .digest("hex");
}

/** Enkripsi PII at-rest: `v1:<iv>:<tag>:<ciphertext>` (base64url). */
export function encryptPii(
  plaintext: string,
  keyMaterial?: string,
): string {
  const key = getPiiEncryptionKey(keyMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}

export function decryptPii(stored: string, keyMaterial?: string): string {
  const key = getPiiEncryptionKey(keyMaterial);
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Format PII terenkripsi tidak valid.");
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

/** Tampilkan NIK tersamar: 4 digit awal + bintang + 2 digit akhir. */
export function maskNik(nik: string): string {
  const clean = normalizeNik(nik);
  if (clean.length <= 6) return "*".repeat(clean.length);
  return `${clean.slice(0, 4)}${"*".repeat(clean.length - 6)}${clean.slice(-2)}`;
}

/** Tampilkan kontak tersamar tanpa membocorkan nomor utuh. */
export function maskContact(contact: string): string {
  const clean = contact.trim();
  if (clean.length <= 4) return "*".repeat(clean.length);
  if (clean.length <= 8) return `${clean.slice(0, 2)}${"*".repeat(clean.length - 4)}${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}${"*".repeat(Math.max(2, clean.length - 6))}${clean.slice(-2)}`;
}
