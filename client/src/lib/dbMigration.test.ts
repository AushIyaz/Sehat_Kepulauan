import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { SehatKepulauanDB } from "./db";

const ALL_TABLES = [
  "clinicalSummariesCache",
  "followUpsCache",
  "masterFacilities",
  "masterIcd10",
  "masterVillages",
  "patientsCache",
  "referralsCache",
  "syncMeta",
  "syncQueue",
];

describe("Dexie upgrade", () => {
  it("v1 -> v3: membuka DB lama, membersihkan antrean v1, menambah tabel baru", async () => {
    const legacy = new Dexie("sehatkepulauan");
    legacy.version(1).stores({
      syncQueue: "++id, idempotencyKey, status, expiresAt",
    });
    await legacy.open();
    await legacy.table("syncQueue").add({
      idempotencyKey: "kunci-lama",
      entity: "referral",
      method: "POST",
      endpoint: "/api/v1/referrals",
      encryptedPayload: "lama",
      status: "TERANTRI",
      decisionAtDevice: "2026-01-01T00:00:00.000Z",
      createdAt: Date.now(),
      expiresAt: Date.now() + 1000,
    });
    legacy.close();

    const upgraded = new SehatKepulauanDB();
    await upgraded.open();
    expect(upgraded.tables.map((table) => table.name).sort()).toEqual(
      [...ALL_TABLES].sort(),
    );
    // Bentuk baris v1 tidak kompatibel -> antrean dibersihkan saat upgrade.
    expect(await upgraded.syncQueue.count()).toBe(0);
    await upgraded.delete();
  });

  it("v2 -> v3: data cache v2 dipertahankan, tabel F5/F6 ditambahkan", async () => {
    const legacy = new Dexie("sehatkepulauan");
    legacy.version(2).stores({
      syncQueue:
        "++id, &idempotencyKey, clientMutationId, entityType, entityId, operation, status, nextRetryAt, expiresAt",
      masterFacilities: "code",
      masterVillages: "code",
      masterIcd10: "code",
      patientsCache: "id, updatedAt",
      referralsCache: "id, referralCode, status, urgency, updatedAt",
      syncMeta: "key",
    });
    await legacy.open();
    await legacy.table("patientsCache").put({
      id: "pasien-v2",
      encryptedPayload: "v1:iv:cipher",
      updatedAt: 1,
    });
    legacy.close();

    const upgraded = new SehatKepulauanDB();
    await upgraded.open();
    expect(await upgraded.patientsCache.get("pasien-v2")).toMatchObject({
      id: "pasien-v2",
    });
    expect(upgraded.tables.map((table) => table.name)).toContain(
      "clinicalSummariesCache",
    );
    expect(upgraded.tables.map((table) => table.name)).toContain("followUpsCache");
    await upgraded.delete();
  });
});
