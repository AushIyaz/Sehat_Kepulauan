import type {
  ClinicalSummary,
  FollowUp,
  SyncPullItem,
  SyncPushItem,
  SyncPushResponse,
} from "@sehatkepulauan/shared";
import {
  ApiClientError,
  authClient,
  secureRandomId,
  type AuthClient,
} from "./api";
import {
  db,
  ensureDbOpen,
  queueExpiry,
  type SyncEntityType,
  type SyncOperation,
  type SyncQueueItem,
} from "./db";
import { decryptPayload, encryptPayload, isLocalKeyLoaded, loadLocalKey } from "./crypto";
import { isWipeInProgress } from "./wipe";

/**
 * Mesin sinkronisasi store-and-forward F7.
 *
 * - Item antrean disimpan terenkripsi (AES-256-GCM) di IndexedDB.
 * - Flush tidak pernah berjalan saat idle-lock aktif, saat offline, atau
 *   sebelum sesi/wipe diperiksa ke server.
 * - Retry memakai exponential backoff + jitter; idempotency key item tetap
 *   sama sehingga pengiriman ulang aman.
 */

const MAX_BATCH_ITEMS = 50;
const MAX_BATCH_BYTES = 45 * 1024;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

export interface EnqueueInput {
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  decisionAtDevice: string;
  idempotencyKey?: string;
  clientMutationId?: string;
}

export async function enqueueMutation(input: EnqueueInput): Promise<number> {
  if (isWipeInProgress()) {
    throw new Error("Perangkat sedang dalam proses wipe; mutasi tidak disimpan.");
  }
  await ensureDbOpen();
  const idempotencyKey = input.idempotencyKey ?? secureRandomId();
  const existing = await db.syncQueue
    .where("idempotencyKey")
    .equals(idempotencyKey)
    .first();
  if (existing?.id) return existing.id;
  const encryptedPayload = await encryptPayload(JSON.stringify(input.payload));
  return db.syncQueue.add({
    idempotencyKey,
    clientMutationId: input.clientMutationId ?? secureRandomId(),
    entityType: input.entityType,
    entityId: input.entityId,
    operation: input.operation,
    encryptedPayload,
    retryCount: 0,
    nextRetryAt: Date.now(),
    lastError: null,
    status: "PENDING",
    decisionAtDevice: input.decisionAtDevice,
    createdAt: Date.now(),
    expiresAt: queueExpiry(),
  });
}

export function backoffDelayMs(
  retryCount: number,
  random: () => number = Math.random,
): number {
  const base = Math.min(BASE_BACKOFF_MS * 2 ** retryCount, MAX_BACKOFF_MS);
  return base + Math.floor(random() * 1_000);
}

async function markRetry(
  item: SyncQueueItem,
  message: string,
  now: number,
  random: () => number,
): Promise<void> {
  if (!item.id) return;
  const retryCount = item.retryCount + 1;
  await db.syncQueue.update(item.id, {
    status: "FAILED",
    retryCount,
    nextRetryAt: now + backoffDelayMs(retryCount, random),
    lastError: message.slice(0, 300),
  });
}

export interface FlushOptions {
  locked?: boolean;
  client?: AuthClient;
  now?: number;
  random?: () => number;
  online?: () => boolean;
  /** Dipanggil bila server memberi sinyal wipe; harus memicu wipe lokal. */
  onWipeRequired?: () => Promise<void> | void;
}

export interface SyncRunResult {
  pushed: number;
  accepted: number;
  conflicts: number;
  failed: number;
  wipeRequired: boolean;
  skippedReason?: "locked" | "offline" | "session" | "key-unavailable" | "wipe";
}

/** Kirim antrean yang jatuh tempo; preflight sesi/wipe wajib lebih dulu. */
export async function flushQueue(options: FlushOptions = {}): Promise<SyncRunResult> {
  const client = options.client ?? authClient;
  const online = options.online ?? (() => navigator.onLine);
  const now = options.now ?? Date.now();
  const random = options.random ?? Math.random;
  const empty: SyncRunResult = {
    pushed: 0,
    accepted: 0,
    conflicts: 0,
    failed: 0,
    wipeRequired: false,
  };

  if (options.locked) return { ...empty, skippedReason: "locked" };
  if (isWipeInProgress()) return { ...empty, skippedReason: "wipe" };
  if (!online()) return { ...empty, skippedReason: "offline" };
  await ensureDbOpen();

  // Preflight: jangan pernah mendorong mutasi sebelum tahu status sesi/wipe.
  try {
    if (!client.getAccessToken() && client.hasSessionHint()) {
      await client.refresh();
    }
    const session = await client.getSession();
    if (session.wipe_required) {
      await options.onWipeRequired?.();
      return { ...empty, wipeRequired: true };
    }
  } catch (error) {
    if (error instanceof ApiClientError && error.wipeRequired) {
      await options.onWipeRequired?.();
      return { ...empty, wipeRequired: true };
    }
    return { ...empty, skippedReason: "session" };
  }

  if (!isLocalKeyLoaded()) {
    try {
      await loadLocalKey();
    } catch {
      return { ...empty, skippedReason: "key-unavailable" };
    }
  }

  const due = (
    await db.syncQueue.where("status").anyOf("PENDING", "FAILED").toArray()
  )
    .filter((item) => item.nextRetryAt <= now)
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));

  const batch: SyncQueueItem[] = [];
  let batchBytes = 0;
  for (const item of due) {
    const size = item.encryptedPayload.length + 256;
    if (batch.length >= MAX_BATCH_ITEMS || batchBytes + size > MAX_BATCH_BYTES) {
      break;
    }
    batch.push(item);
    batchBytes += size;
  }
  if (batch.length === 0) return empty;

  const items: SyncPushItem[] = [];
  try {
    for (const item of batch) {
      items.push({
        client_mutation_id: item.clientMutationId,
        idempotency_key: item.idempotencyKey,
        entity_type: item.entityType,
        operation: item.operation,
        entity_id: item.entityId,
        decision_at_device: item.decisionAtDevice,
        payload: JSON.parse(await decryptPayload(item.encryptedPayload)) as Record<
          string,
          unknown
        >,
      });
    }
  } catch {
    return { ...empty, skippedReason: "key-unavailable" };
  }

  const ids = batch.map((item) => item.id).filter((id): id is number => id !== undefined);
  await db.syncQueue.where("id").anyOf(ids).modify({ status: "SYNCING" });

  let response: SyncPushResponse;
  try {
    response = await client.request<SyncPushResponse>("/sync/push", {
      method: "POST",
      body: { device_id: client.getDeviceId(), items },
      idempotencyKey: secureRandomId(),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal mengirim antrean.";
    for (const item of batch) await markRetry(item, message, now, random);
    return { ...empty, pushed: batch.length, failed: batch.length };
  }

  const byMutation = new Map(
    response.results.map((result) => [result.client_mutation_id, result]),
  );
  let accepted = 0;
  let conflicts = 0;
  let failed = 0;
  for (const item of batch) {
    if (!item.id) continue;
    if (isWipeInProgress()) {
      return {
        pushed: batch.length,
        accepted,
        conflicts,
        failed,
        wipeRequired: true,
        skippedReason: "wipe",
      };
    }
    const result = byMutation.get(item.clientMutationId);
    if (result?.accepted) {
      accepted += 1;
      await db.syncQueue.update(item.id, {
        status: "SYNCED",
        lastError: null,
      });
    } else if (result?.conflict_type) {
      conflicts += 1;
      await db.syncQueue.update(item.id, {
        status: "CONFLICT",
        lastError: (result.message ?? "Konflik sinkronisasi.").slice(0, 300),
      });
    } else {
      failed += 1;
      await markRetry(
        item,
        result?.message ?? "Item ditolak server.",
        now,
        random,
      );
    }
  }

  return {
    pushed: batch.length,
    accepted,
    conflicts,
    failed,
    wipeRequired: false,
  };
}

export interface PullOptions {
  client?: AuthClient;
}

/** Tarik perubahan rujukan inkremental dan simpan terenkripsi di cache lokal. */
export async function pullChanges(
  options: PullOptions = {},
): Promise<{ pulled: number }> {
  if (isWipeInProgress()) return { pulled: 0 };
  await ensureDbOpen();
  const client = options.client ?? authClient;
  const cursorEntry = await db.syncMeta.get("last_cursor");
  const cursor = cursorEntry?.value as string | undefined;
  const page = await client.requestPage<SyncPullItem>(
    `/sync/pull?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
  );
  for (const item of page.data) {
    if (isWipeInProgress()) break;
    await db.referralsCache.put({
      id: item.id,
      referralCode: item.referral_code,
      status: item.status,
      urgency: item.urgency,
      encryptedPayload: await encryptPayload(JSON.stringify(item)),
      updatedAt: Date.now(),
    });
    if (item.clinical_summary) {
      await cacheClinicalSummary(item.id, item.clinical_summary);
    }
    for (const followUp of item.follow_ups ?? []) {
      await cacheFollowUp(followUp);
    }
  }
  if (page.pagination.nextCursor) {
    await db.syncMeta.put({
      key: "last_cursor",
      value: page.pagination.nextCursor,
      updatedAt: Date.now(),
    });
  }
  return { pulled: page.data.length };
}

export interface QueueCounts {
  pending: number;
  failed: number;
  conflicts: number;
  synced: number;
  syncing: number;
  /** Umur antrean tertua yang belum selesai (epoch ms), null bila kosong. */
  oldestCreatedAt: number | null;
}

export async function getQueueCounts(): Promise<QueueCounts> {
  await ensureDbOpen();
  const rows = await db.syncQueue.toArray();
  const active = rows.filter((r) =>
    ["PENDING", "FAILED", "CONFLICT", "SYNCING"].includes(r.status),
  );
  return {
    pending: rows.filter((r) => r.status === "PENDING").length,
    failed: rows.filter((r) => r.status === "FAILED").length,
    conflicts: rows.filter((r) => r.status === "CONFLICT").length,
    synced: rows.filter((r) => r.status === "SYNCED").length,
    syncing: rows.filter((r) => r.status === "SYNCING").length,
    oldestCreatedAt:
      active.length > 0
        ? Math.min(...active.map((r) => r.createdAt))
        : null,
  };
}

/** Simpan payload pasien ke cache lokal (terenkripsi). */
export async function cachePatient(
  id: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await ensureDbOpen();
  await db.patientsCache.put({
    id,
    encryptedPayload: await encryptPayload(JSON.stringify(payload)),
    updatedAt: Date.now(),
  });
}

/** Simpan payload rujukan ke cache lokal (terenkripsi). */
export async function cacheReferral(
  id: string,
  meta: { referralCode: string; status: string; urgency: string },
  payload: Record<string, unknown>,
): Promise<void> {
  await ensureDbOpen();
  await db.referralsCache.put({
    id,
    ...meta,
    encryptedPayload: await encryptPayload(JSON.stringify(payload)),
    updatedAt: Date.now(),
  });
}

/** Baca semua pasien cache (didekripsi hanya di memory untuk match-check lokal). */
export async function readCachedPatients<T>(): Promise<T[]> {
  await ensureDbOpen();
  const rows = await db.patientsCache.toArray();
  const out: T[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(await decryptPayload(row.encryptedPayload)) as T);
    } catch {
      // Baris rusak/kunci berubah: lewati, jangan tampilkan plaintext salah.
    }
  }
  return out;
}

/** Baca semua rujukan cache (offline detail/list & prefill lokal). */
export async function readCachedReferrals<T>(): Promise<T[]> {
  await ensureDbOpen();
  const rows = await db.referralsCache.toArray();
  const out: T[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(await decryptPayload(row.encryptedPayload)) as T);
    } catch {
      // lewati baris rusak
    }
  }
  return out;
}

/** F5: simpan ringkasan klinis terenkripsi (satu per rujukan). */
export async function cacheClinicalSummary(
  referralId: string,
  summary: ClinicalSummary,
): Promise<void> {
  await ensureDbOpen();
  await db.clinicalSummariesCache.put({
    id: summary.id,
    referralId,
    encryptedPayload: await encryptPayload(JSON.stringify(summary)),
    updatedAt: Date.now(),
  });
}

export async function readCachedClinicalSummary(
  referralId: string,
): Promise<ClinicalSummary | null> {
  await ensureDbOpen();
  const row = await db.clinicalSummariesCache
    .where("referralId")
    .equals(referralId)
    .first();
  if (!row) return null;
  try {
    return JSON.parse(await decryptPayload(row.encryptedPayload)) as ClinicalSummary;
  } catch {
    return null;
  }
}

/** F6: simpan/ambil tindak lanjut dari cache terenkripsi. */
export async function cacheFollowUp(followUp: FollowUp): Promise<void> {
  await ensureDbOpen();
  await db.followUpsCache.put({
    id: followUp.id,
    referralId: followUp.referral_id,
    facilityId: followUp.facility_id,
    status: followUp.status,
    dueAt: Date.parse(followUp.due_at),
    encryptedPayload: await encryptPayload(JSON.stringify(followUp)),
    updatedAt: Date.now(),
  });
}

export async function readCachedFollowUps(): Promise<FollowUp[]> {
  await ensureDbOpen();
  const rows = await db.followUpsCache.toArray();
  const out: FollowUp[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(await decryptPayload(row.encryptedPayload)) as FollowUp);
    } catch {
      // lewati baris rusak
    }
  }
  return out.sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at));
}

/** Optimistic update saat offline: metadata index ikut diperbarui. */
export async function updateCachedFollowUp(
  id: string,
  patch: Partial<FollowUp>,
): Promise<FollowUp | null> {
  await ensureDbOpen();
  const row = await db.followUpsCache.get(id);
  if (!row) return null;
  let current: FollowUp;
  try {
    current = JSON.parse(await decryptPayload(row.encryptedPayload)) as FollowUp;
  } catch {
    return null;
  }
  const merged: FollowUp = { ...current, ...patch };
  await db.followUpsCache.put({
    ...row,
    status: merged.status,
    dueAt: Date.parse(merged.due_at),
    encryptedPayload: await encryptPayload(JSON.stringify(merged)),
    updatedAt: Date.now(),
  });
  return merged;
}

/** Hitungan kartu Beranda dari cache saat offline (definisi sama dengan server). */
export async function localFollowUpSummary(): Promise<{
  aktif: number;
  jatuh_tempo: number;
  selesai: number;
}> {
  const rows = await db.followUpsCache.toArray();
  const now = Date.now();
  let aktif = 0;
  let jatuhTempo = 0;
  let selesai = 0;
  for (const row of rows) {
    if (row.status === "DIPESAN") {
      if (row.dueAt >= now) aktif += 1;
      else jatuhTempo += 1;
    } else if (["DILAKSANAKAN", "TIDAK_DILAKSANAKAN"].includes(row.status)) {
      selesai += 1;
    }
  }
  return { aktif, jatuh_tempo: jatuhTempo, selesai };
}
