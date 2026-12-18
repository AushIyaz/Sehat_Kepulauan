import { AUTH_STORAGE_KEYS, type KeyValueStorage } from "./api";

/**
 * Remote wipe lokal (Prompt 1B / F8).
 *
 * Urutan sengaja:
 * 1. Kirim `POST /devices/{id}/wipe-ack` selagi token akses (mungkin sudah
 *    kedaluwarsa ≤7 hari) masih tersedia — server mencatat WIPE_ACKED.
 * 2. Hapus SELURUH database Dexie/IndexedDB lokal (semua tabel, termasuk
 *    draf klinis dan `sync_queue`).
 * 3. Bersihkan storage auth (refresh token + device_id) dan sessionStorage.
 * 4. Panggil pembersih sesi in-memory; UI diarahkan ke layar konfirmasi.
 *
 * Bila ack gagal (mis. offline), wipe lokal TETAP dijalankan: keamanan data
 * perangkat hilang lebih penting daripada konfirmasi ke server.
 */

export interface WipeDatabase {
  delete(): Promise<void>;
}

export type WipeAckState = "sent" | "failed" | "skipped";

export interface WipeResult {
  deviceId: string | null;
  acknowledged: WipeAckState;
  localDataDeleted: boolean;
}

export interface ExecuteLocalWipeOptions {
  deviceId?: string | null;
  accessToken?: string | null;
  storage?: KeyValueStorage;
  database?: WipeDatabase;
  acknowledge?: (
    deviceId: string,
    accessToken: string | null,
  ) => Promise<unknown>;
  clearSession?: () => void;
  clearSessionStorage?: boolean;
}

let wipeInFlight: Promise<WipeResult> | null = null;

function memoryStorage(): KeyValueStorage {
  const memory = new Map<string, string>();
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => void memory.set(key, value),
    removeItem: (key) => void memory.delete(key),
  };
}

function defaultStorage(): KeyValueStorage {
  try {
    return globalThis.localStorage ?? memoryStorage();
  } catch {
    return memoryStorage();
  }
}

/** Dexie dimuat lazily agar modul ini aman diuji tanpa IndexedDB. */
async function deleteDefaultDatabase(): Promise<void> {
  const { db } = await import("./db");
  await db.delete();
}

/**
 * Eksekusi wipe tunggal per aplikasi. Panggilan bersamaan berbagi promise
 * yang sama supaya ack/data deletion tidak berjalan ganda.
 */
export function executeLocalWipe(
  options: ExecuteLocalWipeOptions = {},
): Promise<WipeResult> {
  if (wipeInFlight) return wipeInFlight;

  const run = async (): Promise<WipeResult> => {
    const storage = options.storage ?? defaultStorage();
    const deviceId =
      options.deviceId ?? storage.getItem(AUTH_STORAGE_KEYS[0]);

    let acknowledged: WipeAckState = "skipped";
    if (deviceId && options.acknowledge) {
      try {
        await options.acknowledge(deviceId, options.accessToken ?? null);
        acknowledged = "sent";
      } catch {
        acknowledged = "failed";
      }
    }

    let localDataDeleted = true;
    try {
      await (options.database ?? { delete: deleteDefaultDatabase }).delete();
    } catch {
      localDataDeleted = false;
    }

    for (const key of AUTH_STORAGE_KEYS) storage.removeItem(key);
    if (options.clearSessionStorage !== false) {
      try {
        globalThis.sessionStorage?.clear();
      } catch {
        // Storage bisa diblokir (mode privat); tidak menghalangi wipe.
      }
    }
    options.clearSession?.();

    return { deviceId, acknowledged, localDataDeleted };
  };

  wipeInFlight = run().finally(() => {
    wipeInFlight = null;
  });
  return wipeInFlight;
}
