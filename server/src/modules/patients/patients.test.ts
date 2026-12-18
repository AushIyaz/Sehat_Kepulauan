import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@sehatkepulauan/shared";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";

let h: TestAppHarness;
const facilityId: Record<"pkm" | "rs" | "dinkes" | "otherPkm", string> = {
  pkm: "",
  rs: "",
  dinkes: "",
  otherPkm: "",
};
const tokens: Record<"pkm" | "rs" | "dinkes" | "otherPkm" | "transport", string> = {
  pkm: "",
  rs: "",
  dinkes: "",
  otherPkm: "",
  transport: "",
};

async function makeUser(
  username: string,
  role: Role,
  fid: string | null,
): Promise<string> {
  const mfa = role === "RS";
  const [row] = await h.db("users")
    .insert({
      username,
      password_hash: "test-only-bukan-hash",
      role,
      name: `Uji ${username}`,
      facility_id: fid,
      mfa_enabled: mfa,
      mfa_status: mfa ? "ENABLED" : "DISABLED",
    })
    .returning(["id"]);
  return row.id as string;
}

beforeAll(async () => {
  h = await createTestApp("test_patients");
  const facilities = await h.db("facilities")
    .insert([
      { code: "PKM-UJI-01", name: "Puskesmas Uji", facility_type: "PUSKESMAS" },
      { code: "RSU-UJI-01", name: "RS Uji", facility_type: "RS" },
      { code: "DINKES-UJI-01", name: "Dinkes Uji", facility_type: "DINKES" },
      { code: "PKM-UJI-02", name: "Puskesmas Uji 2", facility_type: "PUSKESMAS" },
    ])
    .returning(["id", "code"]);
  for (const f of facilities) {
    if (f.code === "PKM-UJI-01") facilityId.pkm = f.id;
    if (f.code === "RSU-UJI-01") facilityId.rs = f.id;
    if (f.code === "DINKES-UJI-01") facilityId.dinkes = f.id;
    if (f.code === "PKM-UJI-02") facilityId.otherPkm = f.id;
  }
  await h.db("villages").insert([
    { code: "DESA-UJI-01", name: "Desa Uji 1", facility_id: facilityId.pkm },
    { code: "DESA-UJI-02", name: "Desa Uji 2", facility_id: facilityId.otherPkm },
  ]);

  const pkm = await makeUser("uji.pkm", "PUSKESMAS", facilityId.pkm);
  const rs = await makeUser("uji.rs", "RS", facilityId.rs);
  const dinkes = await makeUser("uji.dinkes", "DINKES", facilityId.dinkes);
  const other = await makeUser("uji.pkm2", "PUSKESMAS", facilityId.otherPkm);
  const transport = await makeUser("uji.transport", "TRANSPORT", null);

  const token = (id: string, role: Role, fid: string | null) =>
    h.signToken({
      sub: id,
      role,
      purpose: "ACCESS",
      ttlMinutes: 15,
      mfaVerified: true,
      did: null,
      dv: 0,
      tv: 0,
    }).token;
  tokens.pkm = token(pkm, "PUSKESMAS", facilityId.pkm);
  tokens.rs = token(rs, "RS", facilityId.rs);
  tokens.dinkes = token(dinkes, "DINKES", facilityId.dinkes);
  tokens.otherPkm = token(other, "PUSKESMAS", facilityId.otherPkm);
  tokens.transport = token(transport, "TRANSPORT", null);
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

function patientPayload(overrides: Record<string, unknown> = {}) {
  return {
    patient_id: randomUUID(),
    full_name: "Ahmad Fauzi",
    nik: "3201010101900001",
    contact: "081234567890",
    birth_date: "1990-05-12",
    age_years: 35,
    sex: "L",
    village_code: "DESA-UJI-01",
    temp_id_flag: false,
    decision_at_device: "2026-01-03T08:00:00+09:00",
    ...overrides,
  };
}

describe("patients F1 (US-PKM-01)", () => {
  it("create meng-enkripsi NIK/kontak, response tersamar, idempotency tidak menyimpan PII mentah", async () => {
    const payload = patientPayload();
    const key = randomUUID();
    const res = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", key)
      .send(payload);
    expect(res.status).toBe(201);
    expect(res.body.data.nik_masked).toMatch(/\*/);
    expect(res.body.data.contact_masked).toMatch(/\*/);
    const bodyText = JSON.stringify(res.body);
    expect(bodyText).not.toContain(payload.nik);
    expect(bodyText).not.toContain(payload.contact);

    const row = await h.db("patients").where({ id: payload.patient_id }).first();
    expect(row.nik_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.nik_hash).not.toBe(payload.nik);
    expect(row.nik_encrypted).not.toContain(payload.nik);
    expect(row.contact_encrypted).not.toContain(payload.contact);

    const idem = await h.db("idempotency_keys").where({ key }).first();
    const stored = JSON.stringify(idem.response_body);
    expect(stored).not.toContain(payload.nik);
    expect(stored).not.toContain(payload.contact);

    // Replay identik -> respons tersimpan; payload beda -> 409.
    const replay = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", key)
      .send(payload);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(res.body);
    const conflict = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", key)
      .send({ ...payload, full_name: "Nama Berbeda" });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");

    // Tanpa Idempotency-Key -> 400.
    const noKey = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .send(patientPayload({ nik: "3201010101900099" }));
    expect(noKey.status).toBe(400);
  }, 60_000);

  it("match-check mengembalikan kandidat mirip dengan PII tersamar", async () => {
    const created = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", randomUUID())
      .send(
        patientPayload({
          patient_id: randomUUID(),
          full_name: "Siti Aminah",
          nik: "3201010202950002",
          birth_date: "1995-02-02",
          age_years: 30,
          sex: "P",
        }),
      );
    expect(created.status).toBe(201);

    const res = await request(h.app)
      .post("/api/v1/patients/match-check")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", randomUUID())
      .send({
        full_name: "Siti Amina",
        birth_date: "1995-02-02",
        sex: "P",
        village_code: "DESA-UJI-01",
      });
    expect(res.status).toBe(200);
    const candidate = res.body.data.candidates.find(
      (c: { id: string }) => c.id === created.body.data.id,
    );
    expect(candidate).toBeTruthy();
    expect(candidate.match_score).toBeGreaterThan(0.8);
    expect(candidate.nik_masked).toMatch(/\*/);
    expect(JSON.stringify(res.body)).not.toContain("3201010202950002");
  }, 60_000);

  it("GET pasien lintas faskes 403 netral + tercatat audit; TRANSPORT 403", async () => {
    const created = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", randomUUID())
      .send(patientPayload({ patient_id: randomUUID(), nik: "3201010303900003" }));
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    const owner = await request(h.app)
      .get(`/api/v1/patients/${id}`)
      .set("Authorization", `Bearer ${tokens.pkm}`);
    expect(owner.status).toBe(200);
    const viewed = await h.db("audit_logs")
      .where({ action: "PATIENT_VIEWED", entity_id: id })
      .first();
    expect(viewed).toBeTruthy();

    const cross = await request(h.app)
      .get(`/api/v1/patients/${id}`)
      .set("Authorization", `Bearer ${tokens.otherPkm}`);
    expect(cross.status).toBe(403);
    expect(cross.body.error.code).toBe("FORBIDDEN");
    expect(JSON.stringify(cross.body)).not.toContain("Ahmad Fauzi");
    expect(JSON.stringify(cross.body)).not.toContain("PKM-UJI-01");
    const denied = await h.db("audit_logs")
      .where({ action: "RBAC_FORBIDDEN", entity_id: id })
      .first();
    expect(denied).toBeTruthy();

    const transport = await request(h.app)
      .get(`/api/v1/patients/${id}`)
      .set("Authorization", `Bearer ${tokens.transport}`);
    expect(transport.status).toBe(403);
  }, 60_000);

  it("merge hanya DINKES, menautkan merged_into_id dan mencatat PATIENT_MERGED", async () => {
    const primary = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", randomUUID())
      .send(patientPayload({ patient_id: randomUUID(), nik: "3201010404900004" }));
    const duplicate = await request(h.app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${tokens.pkm}`)
      .set("Idempotency-Key", randomUUID())
      .send(
        patientPayload({
          patient_id: randomUUID(),
          nik: undefined,
          temp_id_flag: true,
          birth_date: undefined,
          age_years: 35,
        }),
      );
    expect(primary.status).toBe(201);
    expect(duplicate.status).toBe(201);

    const byRs = await request(h.app)
      .post("/api/v1/patients/merge")
      .set("Authorization", `Bearer ${tokens.rs}`)
      .set("Idempotency-Key", randomUUID())
      .send({
        primary_patient_id: primary.body.data.id,
        duplicate_patient_id: duplicate.body.data.id,
        reason: "Duplikat hasil verifikasi",
        decision_at_device: "2026-01-03T09:00:00+09:00",
      });
    expect(byRs.status).toBe(403);

    const merge = await request(h.app)
      .post("/api/v1/patients/merge")
      .set("Authorization", `Bearer ${tokens.dinkes}`)
      .set("Idempotency-Key", randomUUID())
      .send({
        primary_patient_id: primary.body.data.id,
        duplicate_patient_id: duplicate.body.data.id,
        reason: "Duplikat hasil verifikasi",
        decision_at_device: "2026-01-03T09:00:00+09:00",
      });
    expect(merge.status).toBe(200);
    const merged = await h.db("patients")
      .where({ id: duplicate.body.data.id })
      .first();
    expect(merged.merged_into_id).toBe(primary.body.data.id);
    const audit = await h.db("audit_logs")
      .where({ action: "PATIENT_MERGED", entity_id: primary.body.data.id })
      .first();
    expect(audit).toBeTruthy();
  }, 60_000);
});
