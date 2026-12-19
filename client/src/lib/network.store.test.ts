import { beforeEach, describe, expect, it } from "vitest";
import type { SyncQueueItem } from "./db";
import { db } from "./db";
import {
  getNetworkSyncSnapshot,
  refreshQueueCounts,
  syncStatusLabel,
  updateNetworkSync,
  type NetworkSyncSnapshot,
} from "./network.store";

const base: NetworkSyncSnapshot = {
  online: true,
  phase: "idle",
  pending: 0,
  failed: 0,
  conflicts: 0,
  lastSyncedAt: null,
};

function queueRow(status: SyncQueueItem["status"], i: number): SyncQueueItem {
  return {
    idempotencyKey: `kunci-${i}`,
    clientMutationId: `mutasi-${i}`,
    entityType: "REFERRAL",
    entityId: "11111111-1111-4111-8111-111111111111",
    operation: "CREATE",
    encryptedPayload: "v1:iv:cipher",
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    status,
    decisionAtDevice: "2026-01-04T00:00:00.000Z",
    createdAt: 0,
    expiresAt: Date.now() + 1000,
  };
}

beforeEach(async () => {
  await db.syncQueue.clear();
  updateNetworkSync({ ...base });
});

describe("network.store", () => {
  it("label status mengikuti empat kondisi wajib", () => {
    expect(syncStatusLabel({ ...base, online: false, pending: 3 })).toBe(
      "Tersimpan Lokal — Menunggu Jaringan (3 antrean)",
    );
    expect(syncStatusLabel({ ...base, phase: "syncing" })).toBe("Menyinkronkan...");
    expect(syncStatusLabel({ ...base, conflicts: 1 })).toBe(
      "Perlu Perhatian / Konflik",
    );
    expect(syncStatusLabel({ ...base, pending: 2 })).toBe(
      "Tersimpan Lokal — Menunggu Jaringan (2 antrean)",
    );
    expect(syncStatusLabel(base)).toBe("Tersinkronisasi");
  });

  it("refreshQueueCounts membaca status Dexie", async () => {
    await db.syncQueue.bulkAdd([
      queueRow("PENDING", 1),
      queueRow("SYNCING", 2),
      queueRow("FAILED", 3),
      queueRow("CONFLICT", 4),
      queueRow("SYNCED", 5),
    ]);
    await refreshQueueCounts();
    const snapshot = getNetworkSyncSnapshot();
    expect(snapshot.pending).toBe(2);
    expect(snapshot.failed).toBe(1);
    expect(snapshot.conflicts).toBe(1);
  });
});
