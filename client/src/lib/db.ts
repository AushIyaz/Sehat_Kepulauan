import Dexie, { type Table } from "dexie";
import {
  OFFLINE_QUEUE_MIN_RETENTION_HOURS,
  type Facility,
  type Icd10Code,
  type Village,
} from "@sehatkepulauan/shared";

/**
 * IndexedDB lokal (Dexie v2). `sync_queue` HANYA ada di sini — tidak ada
 * tabel sync_queue di PostgreSQL (AGENTS.md §1).
 *
 * Data pasien/rujukan dan payload antrean disimpan TERENKRIPSI
 * (AES-256-GCM, lihat crypto.ts). Tabel master berisi data non-PII.
 * Item antrean minimal dipertahankan 72 jam sebelum boleh kedaluwarsa.
 */

export type SyncEntityType =
  | "PATIENT"
  | "REFERRAL"
  | "CLINICAL_SUMMARY"
  | "FOLLOW_UP"
  | "TRANSPORT_UPDATE";
export type SyncOperation =
  | "CREATE"
  | "UPDATE"
  | "UPDATE_STATUS"
  | "SUPPLEMENT"
  | "MERGE";
export type SyncQueueStatus =
  | "PENDING"
  | "SYNCING"
  | "SYNCED"
  | "CONFLICT"
  | "FAILED";

export interface SyncQueueItem {
  id?: number;
  /** Kunci idempotensi item — juga dikirim di item push ke server. */
  idempotencyKey: string;
  /** UUID mutasi stabil untuk korelasi hasil server. */
  clientMutationId: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  /** Payload JSON terenkripsi AES-256-GCM. */
  encryptedPayload: string;
  retryCount: number;
  nextRetryAt: number;
  lastError: string | null;
  status: SyncQueueStatus;
  /** BR-05: keputusan dibuat di perangkat. */
  decisionAtDevice: string;
  createdAt: number;
  expiresAt: number;
}

export interface SyncMetaEntry {
  key: string;
  value: unknown;
  updatedAt: number;
}

/** Cache pasien/rujukan: hanya ciphertext + metadata non-sensitif. */
export interface EncryptedCacheRow {
  id: string;
  encryptedPayload: string;
  updatedAt: number;
}

export interface ReferralCacheRow extends EncryptedCacheRow {
  referralCode: string;
  status: string;
  urgency: string;
}

/** F5: satu ringkasan klinis per rujukan (ciphertext). */
export interface ClinicalSummaryCacheRow extends EncryptedCacheRow {
  referralId: string;
}

/** F6: tindak lanjut; metadata operasional untuk hitungan offline. */
export interface FollowUpCacheRow extends EncryptedCacheRow {
  referralId: string;
  facilityId: string;
  status: string;
  dueAt: number;
}

export class SehatKepulauanDB extends Dexie {
  syncQueue!: Table<SyncQueueItem, number>;
  masterFacilities!: Table<Facility, string>;
  masterVillages!: Table<Village, string>;
  masterIcd10!: Table<Icd10Code, string>;
  patientsCache!: Table<EncryptedCacheRow, string>;
  referralsCache!: Table<ReferralCacheRow, string>;
  clinicalSummariesCache!: Table<ClinicalSummaryCacheRow, string>;
  followUpsCache!: Table<FollowUpCacheRow, string>;
  syncMeta!: Table<SyncMetaEntry, string>;

  constructor() {
    super("sehatkepulauan");
    this.version(1).stores({
      syncQueue: "++id, idempotencyKey, status, expiresAt",
    });
    this.version(2)
      .stores({
        syncQueue:
          "++id, &idempotencyKey, clientMutationId, entityType, entityId, operation, status, nextRetryAt, expiresAt",
        masterFacilities: "code",
        masterVillages: "code",
        masterIcd10: "code",
        patientsCache: "id, updatedAt",
        referralsCache: "id, referralCode, status, urgency, updatedAt",
        syncMeta: "key",
      })
      .upgrade(async (tx) => {
        // Antrean v1 belum pernah dipakai penuh dan bentuknya tidak
        // kompatibel dengan v2; data master/pasien belum ada.
        await tx.table("syncQueue").clear();
      });
    // v3 (F5/F6): tabel baru; seluruh data v2 dipertahankan.
    this.version(3).stores({
      syncQueue:
        "++id, &idempotencyKey, clientMutationId, entityType, entityId, operation, status, nextRetryAt, expiresAt",
      masterFacilities: "code",
      masterVillages: "code",
      masterIcd10: "code",
      patientsCache: "id, updatedAt",
      referralsCache: "id, referralCode, status, urgency, updatedAt",
      clinicalSummariesCache: "id, referralId, updatedAt",
      followUpsCache: "id, referralId, facilityId, status, dueAt, updatedAt",
      syncMeta: "key",
    });
  }
}

export const db = new SehatKepulauanDB();

export function queueExpiry(from = new Date()): number {
  return from.getTime() + OFFLINE_QUEUE_MIN_RETENTION_HOURS * 60 * 60 * 1000;
}

export function isDatabaseClosedError(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  const message = error instanceof Error ? error.message : String(error);
  return (
    name === "DatabaseClosedError" ||
    name === "InvalidStateError" ||
    /database (has been|is) closed/i.test(message)
  );
}

let openPromise: Promise<void> | null = null;

/**
 * Akses Dexie yang aman setelah wipe/logout/HMR/upgrade.
 * `db.delete()` (remote wipe / logout manual) menutup instance singleton;
 * tanpa re-open, akses berikutnya di tab yang sama melempar
 * DatabaseClosedError. Helper ini membuka ulang instance yang sama
 * (database kosong dibuat ulang bila sudah dihapus).
 */
export async function ensureDbOpen(): Promise<SehatKepulauanDB> {
  if (db.isOpen()) return db;
  if (!openPromise) {
    openPromise = (async () => {
      try {
        await db.open();
      } catch (error) {
        // State transien (versionchange/HMR/delete): tutup lalu coba sekali lagi.
        if (
          !isDatabaseClosedError(error) &&
          (error as { name?: string } | null)?.name !== "VersionError"
        ) {
          throw error;
        }
        db.close();
        await db.open();
      }
    })().finally(() => {
      openPromise = null;
    });
  }
  await openPromise;
  return db;
}

/** Jalankan operasi DB; retry sekali bila koneksi tertutup di tengah jalan. */
export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  await ensureDbOpen();
  try {
    return await operation();
  } catch (error) {
    if (!isDatabaseClosedError(error)) throw error;
    await ensureDbOpen();
    return operation();
  }
}

/**
 * Multi-tab: tab lain melakukan upgrade versi. Tutup koneksi ini agar tidak
 * memblokir; `ensureDbOpen()` akan membuka versi terbaru saat diakses lagi.
 */
db.on("versionchange", () => {
  db.close();
});
