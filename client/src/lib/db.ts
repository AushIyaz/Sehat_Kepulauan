import Dexie, { type Table } from "dexie";
import { OFFLINE_QUEUE_MIN_RETENTION_HOURS } from "@sehatkepulauan/shared";

/**
 * IndexedDB lokal (Dexie). `sync_queue` HANYA ada di sini — tidak ada
 * tabel sync_queue di PostgreSQL (AGENTS.md §1).
 * Item antrean minimal dipertahankan 72 jam sebelum boleh kedaluwarsa.
 */
export interface SyncQueueItem {
  id?: number;
  /** Kunci idempotensi mutasi — dikirim sebagai header Idempotency-Key. */
  idempotencyKey: string;
  entity: "referral" | "transport-update" | "follow-up" | "consultation";
  method: "POST" | "PATCH";
  endpoint: string;
  /** Payload terenkripsi (AES-256-GCM) — lihat crypto.ts. Belum diisi logika penuh. */
  encryptedPayload: string;
  status: "TERANTRI" | "TERKIRIM" | "GAGAL" | "KONFLIK";
  /** BR-05: keputusan dibuat di perangkat. */
  decisionAtDevice: string;
  createdAt: number;
  expiresAt: number;
}

export class SehatKepulauanDB extends Dexie {
  syncQueue!: Table<SyncQueueItem, number>;

  constructor() {
    super("sehatkepulauan");
    this.version(1).stores({
      syncQueue: "++id, idempotencyKey, status, expiresAt",
    });
  }
}

export const db = new SehatKepulauanDB();

export function queueExpiry(from = new Date()): number {
  return from.getTime() + OFFLINE_QUEUE_MIN_RETENTION_HOURS * 60 * 60 * 1000;
}
