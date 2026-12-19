import { beforeEach, describe, expect, it, vi } from "vitest";
import { authClient } from "./api";
import { db } from "./db";
import { clearMasterCache, fetchMaster } from "./masterCache";

beforeEach(async () => {
  vi.restoreAllMocks();
  await db.masterFacilities.clear();
  await db.syncMeta.clear();
});

const facility = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "PKM-CACHE-01",
  name: "Puskesmas Cache",
  facility_type: "PUSKESMAS" as const,
  island: null,
  is_active: true,
};

describe("masterCache (Dexie + ETag)", () => {
  it("menyimpan ke tabel master dan memakai 304 tanpa mengunduh ulang", async () => {
    const spy = vi
      .spyOn(authClient, "requestConditional")
      .mockResolvedValueOnce({
        notModified: false,
        body: {
          data: [facility],
          pagination: { nextCursor: null, hasMore: false, limit: 50 },
        },
        etag: '"v1"',
      } as never);
    const first = await fetchMaster("facilities");
    expect(first).toEqual([facility]);
    expect(await db.masterFacilities.count()).toBe(1);
    expect(spy).toHaveBeenCalledWith("/master/facilities?limit=50", undefined);

    spy.mockResolvedValueOnce({ notModified: true, body: null, etag: '"v1"' } as never);
    const second = await fetchMaster("facilities");
    expect(second).toEqual(first);
    expect(spy).toHaveBeenLastCalledWith("/master/facilities?limit=50", '"v1"');
  });

  it("clearMasterCache mengosongkan tabel dan ETag", async () => {
    vi.spyOn(authClient, "requestConditional").mockResolvedValueOnce({
      notModified: false,
      body: {
        data: [facility],
        pagination: { nextCursor: null, hasMore: false, limit: 50 },
      },
      etag: '"v1"',
    } as never);
    await fetchMaster("facilities");
    await clearMasterCache();
    expect(await db.masterFacilities.count()).toBe(0);
    expect(await db.syncMeta.get("masterEtag:facilities")).toBeUndefined();
  });
});
