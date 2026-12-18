import type { Pagination } from "@sehatkepulauan/shared";
import { authClient } from "./api";

/**
 * Cache data master di localStorage dengan validasi ETag/If-None-Match.
 * Data master tidak mengandung PII pasien, jadi aman dipersistenkan;
 * respons 304 memakai cache lama tanpa mengunduh ulang body.
 */
type MasterKey = "facilities" | "villages" | "icd10";

interface CacheEntry<T> {
  etag: string;
  data: T;
  savedAt: number;
}

const PREFIX = "sehatkepulauan.master.";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read<T>(key: MasterKey): CacheEntry<T> | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(`${PREFIX}${key}`);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    if (Date.now() - entry.savedAt > MAX_AGE_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function write<T>(key: MasterKey, entry: CacheEntry<T>): void {
  try {
    storage()?.setItem(`${PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Kuota penuh/mode privat: cache opsional, data tetap dipakai di memory.
  }
}

export async function fetchMaster<T>(key: MasterKey, limit = 50): Promise<T[]> {
  const cached = read<T[]>(key);
  const result = await authClient.requestConditional<{
    data: T[];
    pagination: Pagination;
  }>(`/master/${key}?limit=${limit}`, cached?.etag);

  if (result.notModified && cached) return cached.data;
  const data = result.body?.data ?? [];
  if (result.etag) {
    write(key, { etag: result.etag, data, savedAt: Date.now() });
  }
  return data;
}

export function clearMasterCache(): void {
  const store = storage();
  if (!store) return;
  for (const key of ["facilities", "villages", "icd10"] as const) {
    store.removeItem(`${PREFIX}${key}`);
  }
}
