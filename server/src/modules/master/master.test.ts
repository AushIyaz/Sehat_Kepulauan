import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";

let h: TestAppHarness;
let token = "";

beforeAll(async () => {
  h = await createTestApp("test_master");
  const facilities = Array.from({ length: 12 }, (_, i) => ({
    code: `PKM-CACHE-${String(i + 1).padStart(2, "0")}`,
    name: `Puskesmas Cache Contoh ${i + 1} (sintetis)`,
    facility_type: "PUSKESMAS",
    island: `Pulau Contoh ${i + 1}`,
  }));
  const inserted = await h.db("facilities").insert(facilities).returning(["id"]);
  await h.db("villages").insert(
    Array.from({ length: 12 }, (_, i) => ({
      code: `DESA-CACHE-${String(i + 1).padStart(2, "0")}`,
      name: `Desa Cache ${i + 1}`,
      facility_id: inserted[0]?.id,
    })),
  );
  await h.db("icd10_codes").insert(
    Array.from({ length: 12 }, (_, i) => ({
      code: `Z${String(i).padStart(2, "0")}.9`,
      description: `Kode uji cache ${i + 1}`,
    })),
  );
  const [user] = await h.db("users")
    .insert({
      username: "uji.master",
      password_hash: "test-only-bukan-hash",
      role: "TRANSPORT",
      name: "Uji Master",
      mfa_enabled: false,
      mfa_status: "DISABLED",
    })
    .returning(["id"]);
  token = h.signToken({
    sub: user.id,
    role: "TRANSPORT",
    purpose: "ACCESS",
    ttlMinutes: 15,
    mfaVerified: true,
    did: null,
    dv: 0,
    tv: 0,
  }).token;
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

describe("master cache ETag (F1 pendukung)", () => {
  it("facilities: 200 + ETag; If-None-Match cocok -> 304 tanpa body", async () => {
    const first = await request(h.app)
      .get("/api/v1/master/facilities?limit=50")
      .set("Authorization", `Bearer ${token}`);
    expect(first.status).toBe(200);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^".+"$/);
    expect(first.headers["cache-control"]).toContain("private");
    expect(first.body.data.length).toBeGreaterThan(0);

    const second = await request(h.app)
      .get("/api/v1/master/facilities?limit=50")
      .set("Authorization", `Bearer ${token}`)
      .set("If-None-Match", etag);
    expect(second.status).toBe(304);
    expect(second.text).toBeFalsy();

    const stale = await request(h.app)
      .get("/api/v1/master/facilities?limit=50")
      .set("Authorization", `Bearer ${token}`)
      .set("If-None-Match", '"etag-lama"');
    expect(stale.status).toBe(200);
  }, 60_000);

  it("villages & icd10 mendukung ETag dan paginasi kursor", async () => {
    for (const path of ["/api/v1/master/villages", "/api/v1/master/icd10"]) {
      const res = await request(h.app)
        .get(`${path}?limit=5`)
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.headers.etag).toBeTruthy();
      expect(res.body.data).toHaveLength(5);
      expect(res.body.pagination.hasMore).toBe(true);
      const next = await request(h.app)
        .get(`${path}?limit=5&cursor=${res.body.pagination.nextCursor}`)
        .set("Authorization", `Bearer ${token}`);
      expect(next.status).toBe(200);
      expect(next.body.data[0].code).not.toBe(res.body.data[0].code);
    }
  }, 60_000);

  it("respons master <= 50 KB dan tanpa token ditolak 401", async () => {
    const res = await request(h.app)
      .get("/api/v1/master/facilities?limit=50")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const masterBytes = Buffer.byteLength(JSON.stringify(res.body), "utf8");
    console.log(`  Master facilities payload: ${masterBytes} bytes`);
    expect(masterBytes).toBeLessThanOrEqual(50 * 1024);
    const anon = await request(h.app).get("/api/v1/master/facilities");
    expect(anon.status).toBe(401);
  }, 60_000);
});
