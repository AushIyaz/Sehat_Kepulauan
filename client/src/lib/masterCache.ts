import type { Pagination } from "@sehatkepulauan/shared";
import type { Table } from "dexie";
import { authClient } from "./api";
import { db, ensureDbOpen, withDbRetry } from "./db";

/**
 * Cache data master di Dexie (`master_facilities`/`master_villages`/
 * `master_icd10`) dengan validasi ETag/If-None-Match. Tidak ada duplikasi
 * cache di localStorage; ETag disimpan di `sync_meta`.
 * Data master tidak mengandung PII pasien sehingga boleh tersimpan
 * sebagai plaintext terstruktur.
 */
type MasterKey = "facilities" | "villages" | "icd10";

interface CodeRow {
  code: string;
}

const ETAG_PREFIX = "masterEtag:";
const LEGACY_PREFIX = "sehatkepulauan.master.";

function tableFor(key: MasterKey): Table<CodeRow, string> {
  const table =
    key === "facilities"
      ? db.masterFacilities
      : key === "villages"
        ? db.masterVillages
        : db.masterIcd10;
  return table as unknown as Table<CodeRow, string>;
}

export async function fetchMaster<T>(key: MasterKey, limit = 50): Promise<T[]> {
  await ensureDbOpen();
  const table = tableFor(key);
  const { etag, cached } = await withDbRetry(async () => ({
    etag: (await db.syncMeta.get(`${ETAG_PREFIX}${key}`))?.value as
      | string
      | undefined,
    cached: (await table.toArray()) as T[],
  }));
  const result = await authClient.requestConditional<{
    data: T[];
    pagination: Pagination;
  }>(`/master/${key}?limit=${limit}`, etag);

  if (result.notModified && cached.length > 0) return cached;
  const data = result.body?.data ?? [];
  await withDbRetry(() =>
    db.transaction("rw", table, db.syncMeta, async () => {
      await table.clear();
      await table.bulkPut(data as unknown as CodeRow[]);
      if (result.etag) {
        await db.syncMeta.put({
          key: `${ETAG_PREFIX}${key}`,
          value: result.etag,
          updatedAt: Date.now(),
        });
      }
    }),
  );
  return data;
}

export async function clearMasterCache(): Promise<void> {
  await withDbRetry(() =>
    db.transaction(
      "rw",
      db.masterFacilities,
      db.masterVillages,
      db.masterIcd10,
      db.syncMeta,
      async () => {
        await db.masterFacilities.clear();
        await db.masterVillages.clear();
        await db.masterIcd10.clear();
        await db.syncMeta.bulkDelete(
          (["facilities", "villages", "icd10"] as const).map(
            (key) => `${ETAG_PREFIX}${key}`,
          ),
        );
      },
    ),
  );
  try {
    const store = globalThis.localStorage;
    if (store) {
      for (const key of ["facilities", "villages", "icd10"]) {
        store.removeItem(`${LEGACY_PREFIX}${key}`);
      }
    }
  } catch {
    // Storage opsional.
  }
}
