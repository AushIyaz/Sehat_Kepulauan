import { db, withDbRetry, type SyncMetaEntry } from "./db";

// Semua akses Dexie lewat helper: wipe/logout bisa menutup instance dan
// sesi berikutnya harus membuka ulang, bukan melempar DatabaseClosedError.
function metaGet(key: string): Promise<SyncMetaEntry | undefined> {
  return withDbRetry(() => db.syncMeta.get(key));
}

function metaPut(entry: SyncMetaEntry): Promise<string> {
  return withDbRetry(() => db.syncMeta.put(entry));
}

function metaBulkDelete(keys: string[]): Promise<void> {
  return withDbRetry(async () => {
    await db.syncMeta.bulkDelete(keys);
  });
}

/**
 * Enkripsi lokal PWA (F7): AES-256-GCM untuk data pasien/rujukan dan isi
 * `sync_queue` sebelum ditulis ke IndexedDB.
 *
 * Kunci:
 * - Satu DEK non-extractable (`extractable: false`) per perangkat,
 *   disimpan sebagai objek CryptoKey di `sync_meta` (bukan byte kunci
 *   mentah/password).
 * - DEK hanya dimuat ke memory saat sesi valid dan layar tidak terkunci;
 *   `clearLocalKeyFromMemory()` dipanggil saat idle lock/logout.
 * - Verifier PBKDF2-SHA-256 (salt perangkat, 210k iterasi) hanya untuk
 *   memeriksa password saat *offline unlock*; maksimal 5 percobaan gagal.
 */

const DEK_META_KEY = "localDek";
const VERIFIER_META_KEY = "unlockVerifier";
const ATTEMPTS_META_KEY = "unlockAttempts";
export const PBKDF2_ITERATIONS = 210_000;
export const MAX_UNLOCK_ATTEMPTS = 5;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let activeKey: CryptoKey | null = null;

export class LocalKeyUnavailableError extends Error {
  constructor(message = "Sesi terkunci: kunci enkripsi lokal tidak tersedia.") {
    super(message);
    this.name = "LocalKeyUnavailableError";
  }
}

export class LocalUnlockBlockedError extends Error {
  constructor(
    message = "Terlalu banyak percobaan. Masuk kembali secara online atau keluar dari perangkat ini.",
  ) {
    super(message);
    this.name = "LocalUnlockBlockedError";
  }
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export function isLocalKeyLoaded(): boolean {
  return activeKey !== null;
}

export function clearLocalKeyFromMemory(): void {
  activeKey = null;
}

/** Muat DEK tersimpan ke memory (hanya setelah sesi valid & tidak terkunci). */
export async function loadLocalKey(): Promise<CryptoKey> {
  if (activeKey) return activeKey;
  const entry = await metaGet(DEK_META_KEY);
  const stored = entry?.value as CryptoKey | undefined;
  if (!stored) {
    throw new LocalKeyUnavailableError(
      "Kunci lokal belum tersedia di perangkat ini. Masuk kembali secara online.",
    );
  }
  activeKey = stored;
  return stored;
}

/** Pastikan DEK ada (dibuat sekali), lalu muat ke memory. */
export async function ensureLocalKey(): Promise<CryptoKey> {
  const existing = await metaGet(DEK_META_KEY);
  if (existing?.value) return loadLocalKey();
  const key = (await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )) as CryptoKey;
  await metaPut({
    key: DEK_META_KEY,
    value: key,
    updatedAt: Date.now(),
  });
  activeKey = key;
  return key;
}

/** Hapus DEK + verifier + hitungan percobaan (logout/remote wipe). */
export async function deleteLocalKeys(): Promise<void> {
  activeKey = null;
  await metaBulkDelete([
    DEK_META_KEY,
    VERIFIER_META_KEY,
    ATTEMPTS_META_KEY,
  ]);
}

export async function generateDeviceKey(): Promise<CryptoKey> {
  return (await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )) as CryptoKey;
}

/** Format `v1:<iv b64>:<ciphertext+tag b64>`; GCM tag menempel di akhir. */
export async function encryptPayload(
  plaintext: string,
  key: CryptoKey | null = activeKey,
): Promise<string> {
  if (!key) throw new LocalKeyUnavailableError();
  const iv = crypto.getRandomValues(new Uint8Array(12)) as Uint8Array<ArrayBuffer>;
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(plaintext),
  );
  return `v1:${toBase64(iv)}:${toBase64(new Uint8Array(cipher))}`;
}

export async function decryptPayload(
  encrypted: string,
  key: CryptoKey | null = activeKey,
): Promise<string> {
  if (!key) throw new LocalKeyUnavailableError();
  const [version, ivPart, cipherPart] = encrypted.split(":");
  if (version !== "v1" || !ivPart || !cipherPart) {
    throw new Error("Format payload terenkripsi tidak valid");
  }
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(ivPart) },
    key,
    fromBase64(cipherPart),
  );
  return decoder.decode(plain);
}

async function derivePasswordBits(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password) as Uint8Array<ArrayBuffer>,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    256,
  );
  return new Uint8Array(bits);
}

interface UnlockVerifier {
  salt: string;
  hash: string;
  iterations: number;
}

interface UnlockAttempts {
  failed: number;
  blocked: boolean;
}

/** Buat verifier sekali (saat password terbukti benar); tidak menyimpan password. */
export async function ensureUnlockVerifier(password: string): Promise<void> {
  const existing = await metaGet(VERIFIER_META_KEY);
  if (existing?.value) return;
  const salt = crypto.getRandomValues(new Uint8Array(16)) as Uint8Array<ArrayBuffer>;
  const hash = await derivePasswordBits(password, salt, PBKDF2_ITERATIONS);
  await metaPut({
    key: VERIFIER_META_KEY,
    value: {
      salt: toBase64(salt),
      hash: toBase64(hash),
      iterations: PBKDF2_ITERATIONS,
    } satisfies UnlockVerifier,
    updatedAt: Date.now(),
  });
  await metaPut({
    key: ATTEMPTS_META_KEY,
    value: { failed: 0, blocked: false } satisfies UnlockAttempts,
    updatedAt: Date.now(),
  });
}

/** Verifikasi password untuk unlock offline; maksimal 5 kegagalan. */
export async function verifyLocalPassword(password: string): Promise<boolean> {
  const attemptsEntry = await metaGet(ATTEMPTS_META_KEY);
  const attempts = (attemptsEntry?.value as UnlockAttempts | undefined) ?? {
    failed: 0,
    blocked: false,
  };
  if (attempts.blocked || attempts.failed >= MAX_UNLOCK_ATTEMPTS) {
    throw new LocalUnlockBlockedError();
  }
  const verifierEntry = await metaGet(VERIFIER_META_KEY);
  const verifier = verifierEntry?.value as UnlockVerifier | undefined;
  if (!verifier) {
    throw new LocalKeyUnavailableError(
      "Verifier lokal tidak ada; masuk kembali secara online.",
    );
  }
  const derived = await derivePasswordBits(
    password,
    fromBase64(verifier.salt),
    verifier.iterations,
  );
  const matches = constantTimeEqual(derived, fromBase64(verifier.hash));
  const next: UnlockAttempts = matches
    ? { failed: 0, blocked: false }
    : { failed: attempts.failed + 1, blocked: attempts.failed + 1 >= MAX_UNLOCK_ATTEMPTS };
  await metaPut({
    key: ATTEMPTS_META_KEY,
    value: next,
    updatedAt: Date.now(),
  });
  if (!matches && next.blocked) throw new LocalUnlockBlockedError();
  return matches;
}

export async function clearUnlockState(): Promise<void> {
  await metaBulkDelete([VERIFIER_META_KEY, ATTEMPTS_META_KEY]);
}
