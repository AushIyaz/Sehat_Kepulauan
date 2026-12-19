import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptPii,
  encryptPii,
  getNikPepper,
  getPiiEncryptionKey,
  hashNik,
  maskContact,
  maskNik,
  normalizeNik,
} from "./pii.js";

describe("PII AES-256-GCM + HMAC pepper", () => {
  it("kunci dari hex/base64/passphrase; kosong fail-closed", () => {
    const raw = randomBytes(32);
    expect(getPiiEncryptionKey(raw.toString("hex"))).toHaveLength(32);
    expect(getPiiEncryptionKey(raw.toString("base64"))).toHaveLength(32);
    expect(getPiiEncryptionKey("passphrase-pii-panjang")).toHaveLength(32);
    expect(() => getPiiEncryptionKey("")).toThrow(/PII_ENCRYPTION_KEY/);
    expect(() => getPiiEncryptionKey("pendek")).toThrow(/PII_ENCRYPTION_KEY/);
    expect(getNikPepper("pepper-yang-cukup-panjang")).toBe(
      "pepper-yang-cukup-panjang",
    );
    expect(() => getNikPepper("")).toThrow(/NIK_HASH_PEPPER/);
    expect(() => getNikPepper("pendek")).toThrow(/NIK_HASH_PEPPER/);
  });

  it("NIK dienkripsi, hash ber-pepper deterministik tanpa NIK mentah", () => {
    const material = randomBytes(32).toString("hex");
    const nik = "3201010101900001";
    const encrypted = encryptPii(nik, material);
    expect(encrypted).not.toContain(nik);
    expect(decryptPii(encrypted, material)).toBe(nik);
    expect(() => decryptPii(encrypted, randomBytes(32).toString("hex"))).toThrow();
    expect(() => decryptPii("format-salah", material)).toThrow();

    const pepper = "pepper-uji-yang-panjang";
    expect(hashNik(nik, pepper)).toBe(hashNik(nik, pepper));
    expect(hashNik(nik, pepper)).not.toBe(hashNik(nik, "pepper-lain-yang-panjang"));
    expect(hashNik(nik, pepper)).not.toContain(nik);
    expect(normalizeNik("3201-0101-0190-0001")).toBe(nik);
  });

  it("masking tidak membocorkan nilai utuh", () => {
    expect(maskNik("3201010101900001")).toBe("3201**********01");
    expect(maskNik("123")).toBe("***");
    expect(maskContact("081234567890")).toContain("*");
    expect(maskContact("081234567890")).not.toBe("081234567890");
    expect(maskContact("123")).toBe("***");
    expect(maskContact("0812345")).toBe("08***45");
  });
});
