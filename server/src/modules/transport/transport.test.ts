import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";
import { seedAuthFixture, type AuthFixture } from "../../test/authFixture.js";

let h: TestAppHarness;
let f: AuthFixture;
let confirmedReferralId = "";
let sentReferralId = "";

const idem = () => randomUUID();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  h = await createTestApp("test_f12");
  f = await seedAuthFixture(h);

  const patient = await request(h.app)
    .post("/api/v1/patients")
    .set(auth(f.tokens.pkm))
    .set("Idempotency-Key", idem())
    .send({
      patient_id: randomUUID(),
      full_name: "Pasien F12",
      birth_date: "1990-05-12",
      age_years: 35,
      sex: "L",
      village_code: "DESA-TST-01",
      temp_id_flag: false,
      decision_at_device: "2026-01-06T08:00:00+09:00",
    });
  expect(patient.status, patient.text).toBe(201);

  const makeReferral = async (): Promise<string> => {
    const res = await request(h.app)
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
        chief_complaint: "Keluhan rahasia F12 (sintetis)",
        working_diagnosis: "Diagnosis rahasia F12 (sintetis)",
        icd10_code: "A09.9",
        vital_signs: "TD rahasia 120/80",
        treatments_given: "Tindakan rahasia",
        referral_reason: "Alasan rahasia",
        decision_at_device: "2026-01-06T08:10:00+09:00",
      });
    expect(res.status, res.text).toBe(201);
    return res.body.data.id as string;
  };

  confirmedReferralId = await makeReferral();
  const confirm = await request(h.app)
    .patch(`/api/v1/referrals/${confirmedReferralId}/status`)
    .set(auth(f.tokens.rs))
    .set("Idempotency-Key", idem())
    .send({ status: "CONFIRMED", decision_at_device: "2026-01-06T09:00:00+09:00" });
  expect(confirm.status, confirm.text).toBe(200);
  sentReferralId = await makeReferral();

  const inTransit = await request(h.app)
    .patch(`/api/v1/referrals/${confirmedReferralId}/status`)
    .set(auth(f.tokens.rs))
    .set("Idempotency-Key", idem())
    .send({ status: "IN_TRANSIT", decision_at_device: "2026-01-06T09:30:00+09:00" });
  expect(inTransit.status, inTransit.text).toBe(200);
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

function updatePayload(overrides: Record<string, unknown> = {}) {
  return {
    client_mutation_id: randomUUID(),
    referral_id: confirmedReferralId,
    vehicle_code: "KM-UJI-01",
    status: "MENUJU_RS",
    eta_at: "2026-01-06T12:00:00+09:00",
    decision_at_device: "2026-01-06T10:00:00+09:00",
    weather_code: "NORMAL",
    ...overrides,
  };
}

describe("F12 transport laut manual", () => {
  it("assignments memuat CONFIRMED & IN_TRANSIT tanpa data klinis", async () => {
    const res = await request(h.app)
      .get("/api/v1/transport/assignments?limit=50")
      .set(auth(f.tokens.transport));
    expect(res.status).toBe(200);
    const row = res.body.data.find(
      (item: { referral_id: string }) => item.referral_id === confirmedReferralId,
    );
    expect(row).toBeTruthy();
    expect(row.status).toBe("IN_TRANSIT");
    expect(row.referral_code).toBeTruthy();
    expect(Object.keys(row).sort()).toEqual(
      [
        "from_facility_code",
        "id",
        "referral_code",
        "referral_id",
        "scheduled_at",
        "status",
        "to_facility_code",
        "weather_code",
      ].sort(),
    );
    expect(JSON.stringify(res.body)).not.toContain("Keluhan rahasia");

    for (const token of [f.tokens.pkm, f.tokens.rs, f.tokens.dinkes]) {
      expect(
        (
          await request(h.app)
            .get("/api/v1/transport/assignments")
            .set(auth(token))
        ).status,
      ).toBe(403);
    }
  }, 60_000);

  it("HIGH_WAVE_BMKG -> WEATHER dengan delay operasional 0; NORMAL terlambat -> OPERATIONAL", async () => {
    const noKey = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .send(updatePayload());
    expect(noKey.status).toBe(400);

    const wave = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(
        updatePayload({
          weather_code: "HIGH_WAVE_BMKG",
          eta_at: "2026-01-06T09:00:00+09:00",
        }),
      );
    expect(wave.status, wave.text).toBe(201);
    expect(wave.body.data.delay_category).toBe("WEATHER");
    expect(wave.body.data.operational_delay_minutes).toBe(0);

    const late = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(
        updatePayload({
          eta_at: new Date(Date.now() - 90 * 60_000).toISOString(),
        }),
      );
    expect(late.status, late.text).toBe(201);
    expect(late.body.data.delay_category).toBe("OPERATIONAL");
    expect(late.body.data.operational_delay_minutes).toBeGreaterThan(0);

    const referral = await h.db("referrals")
      .where({ id: confirmedReferralId })
      .first();
    expect(referral.weather_code).toBe("NORMAL");

    const audit = await h.db("audit_logs")
      .where({ action: "TRANSPORT_UPDATE_RECORDED" })
      .first();
    expect(audit).toBeTruthy();
  }, 60_000);

  it("idempoten per client_mutation_id; rujukan belum CONFIRMED ditolak 409", async () => {
    const payload = updatePayload({ weather_code: "HIGH_WAVE_BMKG" });
    const first = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(payload);
    expect(first.status).toBe(201);
    const replay = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(payload);
    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(
      await h.db("transport_updates")
        .where({ client_mutation_id: payload.client_mutation_id })
        .count(),
    ).toEqual([{ count: "1" }]);

    const notConfirmed = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(updatePayload({ referral_id: sentReferralId }));
    expect(notConfirmed.status).toBe(409);
  }, 60_000);

  it("history menampilkan perjalanan selesai dengan cuaca & delay, tanpa data klinis", async () => {
    const tiba = await request(h.app)
      .post("/api/v1/transport/updates")
      .set(auth(f.tokens.transport))
      .set("Idempotency-Key", idem())
      .send(updatePayload({ status: "TIBA_DI_RS", weather_code: "HIGH_WAVE_BMKG" }));
    expect(tiba.status, tiba.text).toBe(201);

    const history = await request(h.app)
      .get("/api/v1/transport/history?limit=20")
      .set(auth(f.tokens.transport));
    expect(history.status).toBe(200);
    const row = history.body.data.find(
      (item: { referral_id: string }) => item.referral_id === confirmedReferralId,
    );
    expect(row).toBeTruthy();
    expect(row.weather_code).toBe("HIGH_WAVE_BMKG");
    expect(row.delay_category).toBe("WEATHER");
    expect(row).not.toHaveProperty("chief_complaint");
    expect(row).not.toHaveProperty("patient_id");
    expect(JSON.stringify(history.body)).not.toContain("Diagnosis rahasia");
    expect(Buffer.byteLength(JSON.stringify(history.body), "utf8")).toBeLessThanOrEqual(
      50 * 1024,
    );

    for (const token of [f.tokens.pkm, f.tokens.rs, f.tokens.dinkes]) {
      expect(
        (await request(h.app).get("/api/v1/transport/history").set(auth(token)))
          .status,
      ).toBe(403);
      expect(
        (
          await request(h.app)
            .post("/api/v1/transport/updates")
            .set(auth(token))
            .set("Idempotency-Key", idem())
            .send(updatePayload())
        ).status,
      ).toBe(403);
    }
  }, 60_000);
});
