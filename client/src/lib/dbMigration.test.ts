import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { SehatKepulauanDB } from "./db";

describe("Dexie v1 -> v2", () => {
  it("membuka DB lama tanpa error, membersihkan antrean v1, dan menambah tabel baru", async () => {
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
      [
        "masterFacilities",
        "masterIcd10",
        "masterVillages",
        "patientsCache",
        "referralsCache",
        "syncMeta",
        "syncQueue",
      ].sort(),
    );
    // Bentuk baris v1 tidak kompatibel -> antrean dibersihkan saat upgrade.
    expect(await upgraded.syncQueue.count()).toBe(0);
    await upgraded.delete();
  });
});
