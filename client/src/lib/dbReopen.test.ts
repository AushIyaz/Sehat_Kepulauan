import { beforeEach, describe, expect, it, vi } from "vitest";
import { authClient, type KeyValueStorage } from "./api";
import { db, ensureDbOpen, isDatabaseClosedError } from "./db";
import { executeLocalWipe } from "./wipe";
import { fetchMaster } from "./masterCache";

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await ensureDbOpen();
  await db.syncMeta.clear();
  await db.masterFacilities.clear();
});

describe("Dexie tetap dapat dipakai setelah close/delete (regression DatabaseClosedError)", () => {
  it("ensureDbOpen membuka ulang instance yang di-close", async () => {
    await db.syncMeta.put({ key: "uji", value: "tetap-ada", updatedAt: 0 });
    db.close();
    expect(db.isOpen()).toBe(false);
    await ensureDbOpen();
    expect(db.isOpen()).toBe(true);
    expect((await db.syncMeta.get("uji"))?.value).toBe("tetap-ada");
  });

  it("setelah remoteWipeLocalData (db.delete), master cache membuka DB baru tanpa error", async () => {
    await db.syncMeta.put({ key: "akan-hilang", value: 1, updatedAt: 0 });
    await executeLocalWipe({
      deviceId: null,
      storage: memoryStorage(),
      cacheStorage: null,
      clearSessionStorage: false,
    });
    expect(db.isOpen()).toBe(false);

    vi.spyOn(authClient, "requestConditional").mockResolvedValueOnce({
      notModified: false,
      body: {
        data: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            code: "PKM-REOPEN-01",
            name: "Puskesmas Reopen",
            facility_type: "PUSKESMAS",
            island: null,
            is_active: true,
          },
        ],
        pagination: { nextCursor: null, hasMore: false, limit: 50 },
      },
      etag: '"v1"',
    } as never);

    const data = await fetchMaster("facilities");
    expect(data).toHaveLength(1);
    expect(db.isOpen()).toBe(true);
    // Data lama benar-benar terhapus oleh wipe.
    expect(await db.syncMeta.get("akan-hilang")).toBeUndefined();
  });

  it("mengenali bentuk error DatabaseClosedError", () => {
    const error = Object.assign(new Error("Database has been closed"), {
      name: "DatabaseClosedError",
    });
    expect(isDatabaseClosedError(error)).toBe(true);
    expect(isDatabaseClosedError(new Error("lain"))).toBe(false);
  });
});
