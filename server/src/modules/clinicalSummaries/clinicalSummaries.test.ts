import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";
import { seedAuthFixture, type AuthFixture } from "../../test/authFixture.js";

let h: TestAppHarness;
let f: AuthFixture;
let patientId = "";
let referralId = "";

function idem(): string {
  return randomUUID();
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

 beforeAll(async () => {
  h = await createTestApp("test_f5f6");
  f = await seedAuthFixture(h);

  const patient = await request(h.app)
    .post("/api/v1/patients")
    .set(auth(f.tokens.pkm))
    .set("Idempotency-Key", idem())
    .send({
      patient_id: randomUUID(),
      full_name: "Pasien F5 F6",
      birth_date: "1990-05-12",
      age_years: 35,
      sex: "L",
      village_code: "DESA-TST-01",
      temp_id_flag: false,
      decision_at_device: "2026-01-05T08:00:00+09:00",
    });
  expect(patient.status, patient.text).toBe(201);
  patientId = patient.body.data.id;

  const referral = await request(h.app)
    .post("/api/v1/referrals")
    .set(auth(f.tokens.pkm))
    .set("Idempotency-Key", idem())
    .send({
      referral_id: randomUUID(),
      patient_id: patientId,
      from_facility_code: "PKM-TST-01",
      to_facility_code: "RSU-TST-01",
      urgency: "RUTIN",
      age_years: 35,
      sex: "L",
      chief_complaint: "Demam (sintetis)",
      working_diagnosis: "Diare (sintetis)",
      icd10_code: "A09.9",
      vital_signs: "Suhu 38 (sintetis)",
      treatments_given: "Rehidrasi (sintetis)",
      referral_reason: "Observasi (sintetis)",
      decision_at_device: "2026-01-05T08:10:00+09:00",
    });
  expect(referral.status, referral.text).toBe(201);
  referralId = referral.body.data.id;
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

describe("F5 — ringkasan klinis & prefill", () => {
  it("prefill hanya RS tujuan; summary dapat dibaca faskes terkait, TRANSPORT 403", async () => {
    const prefill = await request(h.app)
      .get(`/api/v1/referrals/${referralId}/clinical-summary/prefill`)
      .set(auth(f.tokens.rs));
    expect(prefill.status).toBe(200);
    expect(prefill.body.data.summary).toContain("Demam (sintetis)");
    expect(prefill.body.data.icd10_code).toBe("A09.9");
    expect(prefill.body.data.structured.vital_signs).toContain("Suhu 38");
    expect(JSON.stringify(prefill.body)).not.toContain("NIK");

    for (const token of [f.tokens.pkm, f.tokens.transport, f.tokens.dinkes]) {
      expect(
        (
          await request(h.app)
            .get(`/api/v1/referrals/${referralId}/clinical-summary/prefill`)
            .set(auth(token))
        ).status,
      ).toBe(403);
    }

    const put = await request(h.app)
      .put(`/api/v1/referrals/${referralId}/clinical-summary`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        summary: "Ringkasan klinis awal (sintetis)",
        icd10_code: "A09.9",
        structured: { vital_signs: "Suhu 38 (sintetis)" },
        decision_at_device: "2026-01-05T09:00:00+09:00",
      });
    expect(put.status, put.text).toBe(200);
    expect(put.body.data.version).toBe(1);

    for (const token of [f.tokens.pkm, f.tokens.dinkes]) {
      const read = await request(h.app)
        .get(`/api/v1/referrals/${referralId}/clinical-summary`)
        .set(auth(token));
      expect(read.status).toBe(200);
      expect(read.body.data.summary).toContain("Ringkasan klinis awal");
      expect(JSON.stringify(read.body)).not.toMatch(/3201\*|\d{16}/);
    }
    expect(
      (
        await request(h.app)
          .get(`/api/v1/referrals/${referralId}/clinical-summary`)
          .set(auth(f.tokens.transport))
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .get(`/api/v1/referrals/${referralId}/clinical-summary`)
          .set(auth(f.tokens.rs2))
      ).status,
    ).toBe(403);
  }, 60_000);

  it("base_version mencegah timpa-silang; ICD divalidasi master; tanpa Idempotency-Key 400", async () => {
    const update = await request(h.app)
      .put(`/api/v1/referrals/${referralId}/clinical-summary`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        summary: "Ringkasan klinis v2 (sintetis)",
        base_version: 1,
        decision_at_device: "2026-01-05T09:30:00+09:00",
      });
    expect(update.status).toBe(200);
    expect(update.body.data.version).toBe(2);

    const stale = await request(h.app)
      .put(`/api/v1/referrals/${referralId}/clinical-summary`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        summary: "Edit basi (sintetis)",
        base_version: 1,
        decision_at_device: "2026-01-05T09:40:00+09:00",
      });
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.current_version).toBe(2);

    const badIcd = await request(h.app)
      .put(`/api/v1/referrals/${referralId}/clinical-summary`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        summary: "ICD salah",
        icd10_code: "ZZ99.9",
        decision_at_device: "2026-01-05T09:40:00+09:00",
      });
    expect(badIcd.status).toBe(400);

    const noKey = await request(h.app)
      .put(`/api/v1/referrals/${referralId}/clinical-summary`)
      .set(auth(f.tokens.rs))
      .send({
        summary: "Tanpa key",
        decision_at_device: "2026-01-05T09:40:00+09:00",
      });
    expect(noKey.status).toBe(400);

    const audit = await h.db("audit_logs")
      .whereIn("action", ["CLINICAL_SUMMARY_CREATED", "CLINICAL_SUMMARY_UPDATED"])
      .where({ entity_id: referralId });
    expect(audit.length).toBeGreaterThanOrEqual(2);
  }, 60_000);
});

describe("F6 — rujuk balik & tindak lanjut 14 hari", () => {
  it("hanya setelah SERVED; due_at = received_at_server + 14 hari; ringkasan saling lepas", async () => {
    const early = await request(h.app)
      .post(`/api/v1/referrals/${referralId}/follow-ups`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        instructions: "Kontrol ulang",
        decision_at_device: "2026-01-05T10:00:00+09:00",
      });
    expect(early.status).toBe(409);

    for (const status of ["CONFIRMED", "IN_TRANSIT", "ARRIVED", "SERVED"]) {
      const res = await request(h.app)
        .patch(`/api/v1/referrals/${referralId}/status`)
        .set(auth(f.tokens.rs))
        .set("Idempotency-Key", idem())
        .send({
          status,
          decision_at_device: "2026-01-05T10:00:00+09:00",
        });
      expect(res.status, res.text).toBe(200);
    }

    const created = await request(h.app)
      .post(`/api/v1/referrals/${referralId}/follow-ups`)
      .set(auth(f.tokens.rs))
      .set("Idempotency-Key", idem())
      .send({
        follow_up_id: randomUUID(),
        instructions: "Kontrol luka dan minum obat teratur",
        medication_plan: "Amoksisilin 3x1 selama 5 hari",
        control_date: "2026-01-19",
        decision_at_device: "2026-01-05T11:00:00+09:00",
      });
    expect(created.status, created.text).toBe(201);
    const followUp = created.body.data;
    expect(followUp.facility_id).toBe(f.facilityId.pkm);
    expect(followUp.status).toBe("DIPESAN");
    const diffDays =
      (new Date(followUp.due_at).getTime() -
        new Date(followUp.received_at_server).getTime()) /
      86_400_000;
    expect(Math.round(diffDays)).toBe(14);

    const list = await request(h.app)
      .get("/api/v1/follow-ups")
      .set(auth(f.tokens.pkm));
    expect(list.status).toBe(200);
    expect(
      list.body.data.some((row: { id: string }) => row.id === followUp.id),
    ).toBe(true);

    let summary = await request(h.app)
      .get("/api/v1/follow-ups/summary")
      .set(auth(f.tokens.pkm));
    expect(summary.body.data).toEqual({ aktif: 1, jatuh_tempo: 0, selesai: 0 });

    // Lewatkan due_at -> jatuh tempo (definisi saling lepas).
    await h.db("follow_ups")
      .where({ id: followUp.id })
      .update({ due_at: new Date(Date.now() - 86_400_000) });
    summary = await request(h.app)
      .get("/api/v1/follow-ups/summary")
      .set(auth(f.tokens.pkm));
    expect(summary.body.data).toEqual({ aktif: 0, jatuh_tempo: 1, selesai: 0 });

    for (const token of [f.tokens.rs, f.tokens.transport, f.tokens.dinkes]) {
      expect(
        (await request(h.app).get("/api/v1/follow-ups").set(auth(token))).status,
      ).toBe(403);
    }
  }, 60_000);

  it("menandai selesai idempoten, final berbeda 409, audit metadata tanpa PII", async () => {
    const row = await h.db("follow_ups").where({ referral_id: referralId }).first();
    const done = await request(h.app)
      .patch(`/api/v1/follow-ups/${row.id}`)
      .set(auth(f.tokens.pkm))
      .set("Idempotency-Key", idem())
      .send({
        status: "DILAKSANAKAN",
        notes: "Pasien kontrol, kondisi membaik",
        decision_at_device: "2026-01-06T08:00:00+09:00",
      });
    expect(done.status, done.text).toBe(200);
    expect(done.body.data.status).toBe("DILAKSANAKAN");
    expect(done.body.data.completed_at).toBeTruthy();

    const replay = await request(h.app)
      .patch(`/api/v1/follow-ups/${row.id}`)
      .set(auth(f.tokens.pkm))
      .set("Idempotency-Key", idem())
      .send({
        status: "DILAKSANAKAN",
        decision_at_device: "2026-01-06T08:05:00+09:00",
      });
    expect(replay.status).toBe(200);

    const different = await request(h.app)
      .patch(`/api/v1/follow-ups/${row.id}`)
      .set(auth(f.tokens.pkm))
      .set("Idempotency-Key", idem())
      .send({
        status: "TIDAK_DILAKSANAKAN",
        decision_at_device: "2026-01-06T08:10:00+09:00",
      });
    expect(different.status).toBe(409);

    const cross = await request(h.app)
      .patch(`/api/v1/follow-ups/${row.id}`)
      .set(auth(f.tokens.rs2))
      .set("Idempotency-Key", idem())
      .send({
        status: "DILAKSANAKAN",
        decision_at_device: "2026-01-06T08:10:00+09:00",
      });
    expect(cross.status).toBe(403);

    const summary = await request(h.app)
      .get("/api/v1/follow-ups/summary")
      .set(auth(f.tokens.pkm));
    expect(summary.body.data).toEqual({ aktif: 0, jatuh_tempo: 0, selesai: 1 });

    const audit = await h.db("audit_logs")
      .where({ action: "FOLLOW_UP_COMPLETED", entity_id: row.id })
      .first();
    expect(audit).toBeTruthy();
    expect(audit.metadata.final_status).toBe("DILAKSANAKAN");
    expect(JSON.stringify(audit.metadata)).not.toContain("kondisi membaik");
  }, 60_000);
});
