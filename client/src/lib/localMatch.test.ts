import { beforeEach, describe, expect, it } from "vitest";
import { clearLocalKeyFromMemory, ensureLocalKey } from "./crypto";
import { db } from "./db";
import { localMatchPatients } from "./localMatch";
import { cachePatient } from "./sync-engine";

beforeEach(async () => {
  clearLocalKeyFromMemory();
  await db.patientsCache.clear();
  await db.syncMeta.clear();
  await ensureLocalKey();
});

describe("match-check lokal offline", () => {
  it("menemukan kandidat dari patients_cache terenkripsi dan menyamarkan NIK", async () => {
    await cachePatient("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      synthetic_code: "SYN-LOKAL-1",
      full_name: "Ahmad Fauzi",
      nik: "3201010101900001",
      contact: "081234567890",
      birth_date: "1990-01-01",
      age_years: 35,
      sex: "L",
      village_code: "DESA-UJI-01",
      is_temp_id: false,
      created_at: "2026-01-04T00:00:00.000Z",
      updated_at: "2026-01-04T00:00:00.000Z",
    });

    const raw = await db.patientsCache.toArray();
    expect(JSON.stringify(raw)).not.toContain("Ahmad Fauzi");
    expect(JSON.stringify(raw)).not.toContain("3201010101900001");

    const candidates = await localMatchPatients({
      full_name: "Ahmad Fauzy",
      birth_date: "1990-01-01",
      village_code: "DESA-UJI-01",
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.id).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(candidates[0]?.nik_masked).toMatch(/\*/);
    expect(candidates[0]?.match_score).toBeGreaterThan(0.5);
  });

  it("tidak mengembalikan pasien dengan identitas berbeda", async () => {
    await cachePatient("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      synthetic_code: "SYN-LOKAL-2",
      full_name: "Maria Lestari",
      birth_date: "1980-02-02",
      village_code: "DESA-UJI-02",
      is_temp_id: false,
      created_at: "2026-01-04T00:00:00.000Z",
      updated_at: "2026-01-04T00:00:00.000Z",
    });
    const candidates = await localMatchPatients({
      full_name: "Ahmad Fauzi",
      birth_date: "1990-01-01",
    });
    expect(candidates).toHaveLength(0);
  });
});
