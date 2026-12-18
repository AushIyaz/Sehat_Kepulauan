/**
 * Stub Web Crypto API — AES-256-GCM untuk payload IndexedDB.
 * Kerangka Iterasi 1: pembuatan kunci per-perangkat dan rotasi kunci
 * BELUM diimplementasikan; fungsi di bawah siap dipakai tanpa logika bisnis.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

export async function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function encryptPayload(
  plaintext: string,
  key: CryptoKey,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)) as Uint8Array<ArrayBuffer>;
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(plaintext),
  );
  return `${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`;
}

export async function decryptPayload(
  encrypted: string,
  key: CryptoKey,
): Promise<string> {
  const [ivPart, cipherPart] = encrypted.split(".");
  if (!ivPart || !cipherPart) throw new Error("Format payload terenkripsi tidak valid");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(ivPart) },
    key,
    fromBase64(cipherPart),
  );
  return decoder.decode(plain);
}
