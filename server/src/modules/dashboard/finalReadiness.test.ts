import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";
import { seedAuthFixture, type AuthFixture } from "../../test/authFixture.js";
import { csvCell } from "../exports/exports.service.js";

let h: TestAppHarness;
let f: AuthFixture;
let referralId = "";
let patientNik = "";
let patientContact = "";
let patientName = "";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const idem = () => randomUUID();

beforeAll(async () => {
  h = await createTestApp("test_final_slice");
  f = await seedAuthFixture(h);
  patientNik = "3201010101900001";
  patientContact = "081234567890";
  patientName = "Nama Pasien Rahasia Final";

  const patient = await request(h.app)
    .post("/api/v1/patients")
    .set(auth(f.tokens.pkm))
    .set("Idempotency-Key", idem())
    .send({
      patient_id: randomUUID(),
      full_name: patientName,
      nik: patientNik,
      contact: patientContact,
      birth_date: "1990-05-12",
      age_years: 35,
      sex: "L",
      village_code: "DESA-TST-01",
      temp_id_flag: false,
      decision_at_device: "2026-01-07T08:00:00+09:00",
    });
  expect(patient.status, patient.text).toBe(201);

  const referral = await request(h.app)
    .post("/api/v1/referrals")
    .set(auth(f.tokens.pkm))
    .set("Idempotency-Key", idem())
    .send({
      referral_id: randomUUID(),
      patient_id: patient.body.data.id,
      from_facility_code: "PKM-TST-01",
      to_facility_code: "RSU-TST-01",
      urgency: "RUTIN",
      age_years: 35,
      sex: "L",
      chief_complaint: "Keluhan final (sintetis)",
      working_diagnosis: "Diagnosis final (sintetis)",
      icd10_code: "A09.9",
      vital_signs: "TD 120/80 (sintetis)",
      treatments_given: "Rehidrasi (sintetis)",
      referral_reason: "Observasi final (sintetis)",
      decision_at_device: "2026-01-07T08:10:00+09:00",
    });
  expect(referral.status, referral.text).toBe(201);
  referralId = referral.body.data.id;

  const confirm = await request(h.app)
    .patch(`/api/v1/referrals/${referralId}/status`)
    .set(auth(f.tokens.rs))
    .set("Idempotency-Key", idem())
    .send({ status: "CONFIRMED", decision_at_device: "2026-01-07T09:00:00+09:00" });
  expect(confirm.status, confirm.text).toBe(200);

  const weatherUpdate = await request(h.app)
    .post("/api/v1/transport/updates")
    .set(auth(f.tokens.transport))
    .set("Idempotency-Key", idem())
    .send({
      client_mutation_id: randomUUID(),
      referral_id: referralId,
      status: "MENUJU_RS",
      weather_code: "HIGH_WAVE_BMKG",
      eta_at: "2026-01-07T09:30:00+09:00",
      decision_at_device: "2026-01-07T09:15:00+09:00",
    });
  expect(weatherUpdate.status, weatherUpdate.text).toBe(201);
  const operationalUpdate = await request(h.app)
    .post("/api/v1/transport/updates")
    .set(auth(f.tokens.transport))
    .set("Idempotency-Key", idem())
    .send({
      client_mutation_id: randomUUID(),
      referral_id: referralId,
      status: "MENUJU_RS",
      weather_code: "NORMAL",
      eta_at: new Date(Date.now() - 120 * 60_000).toISOString(),
      decision_at_device: "2026-01-07T09:20:00+09:00",
    });
  expect(operationalUpdate.status, operationalUpdate.text).toBe(201);
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

describe("final slice F9/F10/F11", () => {
  it("(a) non-DINKES 403 di semua endpoint F9/F10/F11", async () => {
    for (const token of [f.tokens.pkm, f.tokens.rs, f.tokens.transport]) {
      expect(
        (await request(h.app).get("/api/v1/dashboard/mov").set(auth(token))).status,
      ).toBe(403);
      expect(
        (await request(h.app).get("/api/v1/exports/referrals.csv").set(auth(token)))
          .status,
      ).toBe(403);
      expect(
        (await request(h.app).get("/api/v1/fhir/Bundle").set(auth(token))).status,
      ).toBe(403);
      expect(
        (
          await request(h.app)
            .post("/api/v1/migrations/dry-run")
            .set(auth(token))
            .set("Idempotency-Key", idem())
            .send({ csv: "x" })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(h.app)
            .post("/api/v1/migrations/commit")
            .set(auth(token))
            .set("Idempotency-Key", idem())
            .send({})
        ).status,
      ).toBe(403);
    }
  }, 60_000);

  it("(b) CSV & FHIR bebas NIK/kontak/nama; CSV injection dinetralkan", async () => {
    const csv = await request(h.app)
      .get("/api/v1/exports/referrals.csv")
      .set(auth(f.tokens.dinkes));
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).not.toContain(patientNik);
    expect(csv.text).not.toContain(patientContact);
    expect(csv.text).not.toContain(patientName);
    expect(csv.text).toContain("patient_pseudonym");

    const fhir = await request(h.app)
      .get("/api/v1/fhir/Bundle")
      .set(auth(f.tokens.dinkes));
    expect(fhir.status).toBe(200);
    expect(fhir.body.resourceType).toBe("Bundle");
    const resourceTypes = new Set(
      fhir.body.entry.map((e: { resource: { resourceType: string } }) => e.resource.resourceType),
    );
    expect(resourceTypes.has("Patient")).toBe(true);
    expect(resourceTypes.has("ServiceRequest")).toBe(true);
    expect(resourceTypes.has("Condition")).toBe(true);
    expect(resourceTypes.has("Observation")).toBe(true);
    expect(resourceTypes.has("Encounter")).toBe(true);
    const fhirText = JSON.stringify(fhir.body);
    expect(fhirText).not.toContain(patientNik);
    expect(fhirText).not.toContain(patientContact);
    expect(fhirText).not.toContain(patientName);

    for (const dangerous of ["=SUM(A1)", "+cmd", "-2+3", "@import", "\tX", "\rX"]) {
      const escaped = csvCell(dangerous);
      // Prefix apostrof bisa berada di awal sel atau setelah tanda kutip CSV.
      expect(escaped.startsWith("'") || escaped.startsWith("\"'")).toBe(true);
    }
    expect(csvCell("normal")).toBe("normal");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");

    const exports = await h.db("audit_logs").where({ action: "DATA_EXPORTED" });
    expect(exports.length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("(c) F9 memisahkan WEATHER (HIGH_WAVE_BMKG) dari OPERATIONAL", async () => {
    const res = await request(h.app)
      .get("/api/v1/dashboard/mov")
      .set(auth(f.tokens.dinkes));
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.total_referrals).toBeGreaterThan(0);
    expect(data.by_status.length).toBeGreaterThan(0);
    expect(data.by_village.length).toBeGreaterThan(0);
    expect(data.delay.weather_updates).toBeGreaterThanOrEqual(1);
    expect(data.delay.operational_updates).toBeGreaterThanOrEqual(1);
    expect(data.delay.by_weather_code.HIGH_WAVE_BMKG).toBeGreaterThanOrEqual(1);
    expect(data.delay.weather_delay_minutes).toBeGreaterThanOrEqual(0);
    expect(data.delay.operational_delay_minutes).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain(patientNik);
    expect(JSON.stringify(res.body)).not.toContain(patientName);
  }, 60_000);

  it("(d) dry-run F10 menyimpan metadata; commit 403 BR-08 + audit", async () => {
    const csv = [
      "referral_code,from_facility_code,to_facility_code,urgency,decision_at_device,icd10_code",
      "REF-HIST-1,PKM-TST-01,RSU-TST-01,RUTIN,2026-01-01T08:00:00+09:00,A09.9",
      "REF-HIST-2,PKM-TIDAK-ADA,RSU-TST-01,RUTIN,bukan-tanggal,ZZ99.9",
    ].join("\n");
    const dryRun = await request(h.app)
      .post("/api/v1/migrations/dry-run")
      .set(auth(f.tokens.dinkes))
      .set("Idempotency-Key", idem())
      .send({ csv, period_months: 12 });
    expect(dryRun.status, dryRun.text).toBe(200);
    expect(dryRun.body.data.total_rows).toBe(2);
    expect(dryRun.body.data.valid_rows).toBe(1);
    expect(dryRun.body.data.anomalies.length).toBeGreaterThanOrEqual(3);
    expect(dryRun.body.data.sample).toHaveLength(2);
    expect(dryRun.body.data.dpia_approved).toBe(false);
    const batch = await h.db("migration_batches")
      .where({ batch_code: dryRun.body.data.batch_code })
      .first();
    expect(batch.status).toBe("DRY_RUN");

    const commit = await request(h.app)
      .post("/api/v1/migrations/commit")
      .set(auth(f.tokens.dinkes))
      .set("Idempotency-Key", idem())
      .send({ batch_code: dryRun.body.data.batch_code });
    expect(commit.status).toBe(403);
    expect(commit.body.error.code).toBe("PRE_DPIA_BLOCKED");
    const blocked = await h.db("audit_logs")
      .where({ action: "MIGRATION_BLOCKED_PRE_DPIA" })
      .orderBy("received_at_server", "desc")
      .first();
    expect(blocked).toBeTruthy();
    expect(JSON.stringify(blocked.metadata)).not.toContain(patientNik);
  }, 60_000);
});
