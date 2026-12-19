import { beforeEach, describe, expect, it } from "vitest";
import type { SyncQueueItem } from "./db";
import { db } from "./db";
import {
  getNetworkSyncSnapshot,
  isQueueAged,
  queueAgeLabel,
  refreshQueueCounts,
  syncStatusLabel,
  updateNetworkSync,
  type NetworkSyncSnapshot,
} from "./network.store";

const base: NetworkSyncSnapshot = {
  online: true,
  phase: "idle",
  pending: 0,
  syncing: 0,
  failed: 0,
  conflicts: 0,
  oldestQueuedAt: null,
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
    createdAt: 1_700_000_000_000 + i,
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
    expect(snapshot.pending).toBe(1);
    expect(snapshot.syncing).toBe(1);
    expect(snapshot.failed).toBe(1);
    expect(snapshot.conflicts).toBe(1);
    expect(snapshot.oldestQueuedAt).toBeGreaterThan(0);
  });

  it("umur antrean diformat jam/hari dan memicu peringatan 72 jam", () => {
    const now = Date.UTC(2026, 0, 10);
    expect(queueAgeLabel(now - 5 * 3_600_000, now)).toBe("5 jam");
    expect(queueAgeLabel(now - 50 * 3_600_000, now)).toBe("2 hari");
    expect(queueAgeLabel(null, now)).toBe("—");
    expect(isQueueAged(now - 73 * 3_600_000, now)).toBe(true);
    expect(isQueueAged(now - 71 * 3_600_000, now)).toBe(false);
    expect(isQueueAged(null, now)).toBe(false);
  });
});
