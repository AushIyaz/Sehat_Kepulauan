import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import {
  LocalUnlockBlockedError,
  clearLocalKeyFromMemory,
  decryptPayload,
  deleteLocalKeys,
  encryptPayload,
  ensureLocalKey,
  ensureUnlockVerifier,
  isLocalKeyLoaded,
  loadLocalKey,
  verifyLocalPassword,
} from "./crypto";

beforeEach(async () => {
  clearLocalKeyFromMemory();
  await db.syncMeta.clear();
});

describe("crypto lokal AES-256-GCM (F7)", () => {
  it("DEK non-extractable dipulihkan dari IndexedDB; ciphertext tidak memuat plaintext", async () => {
    const key = await ensureLocalKey();
    expect(key.extractable).toBe(false);
    expect(isLocalKeyLoaded()).toBe(true);

    const plaintext = "NIK 3201010101900001 kontak 081234567890";
    const ciphertext = await encryptPayload(plaintext);
    expect(ciphertext).not.toContain("3201010101900001");
    expect(ciphertext).not.toContain("081234567890");
    expect(ciphertext.startsWith("v1:")).toBe(true);

    clearLocalKeyFromMemory();
    expect(isLocalKeyLoaded()).toBe(false);
    const restored = await loadLocalKey();
    expect(await decryptPayload(ciphertext, restored)).toBe(plaintext);
  });

  it("kunci salah gagal dekripsi (GCM tag)", async () => {
    await ensureLocalKey();
    const ciphertext = await encryptPayload("rahasia");
    const other = (await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    )) as CryptoKey;
    await expect(decryptPayload(ciphertext, other)).rejects.toBeTruthy();
  });

  it("verifier PBKDF2: password benar diterima, 5 kegagalan memblokir", async () => {
    await ensureUnlockVerifier("KataSandiUji123!");
    expect(await verifyLocalPassword("salah")).toBe(false);
    expect(await verifyLocalPassword("KataSandiUji123!")).toBe(true);

    for (let i = 0; i < 5; i += 1) {
      await verifyLocalPassword("salah").catch(() => undefined);
    }
    await expect(verifyLocalPassword("KataSandiUji123!")).rejects.toBeInstanceOf(
      LocalUnlockBlockedError,
    );

    await deleteLocalKeys();
    expect(await db.syncMeta.get("unlockVerifier")).toBeUndefined();
    expect(await db.syncMeta.get("localDek")).toBeUndefined();
  });
});
