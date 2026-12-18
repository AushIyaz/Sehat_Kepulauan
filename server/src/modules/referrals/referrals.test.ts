import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

const payload = {
  referral_id: "11111111-1111-4111-8111-111111111111",
  patient_id: "22222222-2222-4222-8222-222222222222",
  from_facility_code: "PKM-MLK-01",
  to_facility_code: "RSU-MLK-01",
  urgency: "RUTIN",
  age_years: 54,
  sex: "P",
  chief_complaint: "Nyeri dada (sintetis)",
  working_diagnosis: "Nyeri dada tak terinci (sintetis)",
  vital_signs: "TD 120/80 mmHg (sintetis)",
  treatments_given: "Oksigen (sintetis)",
  referral_reason: "Perlu evaluasi di RS (sintetis)",
  decision_at_device: "2026-01-01T08:00:00+09:00",
};

describe("referrals (stub)", () => {
  it("POST tanpa Idempotency-Key ditolak 400", async () => {
    const res = await request(createApp()).post("/api/v1/referrals").send(payload);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("POST dengan Idempotency-Key mencapai stub (501)", async () => {
    const res = await request(createApp())
      .post("/api/v1/referrals")
      .set("Idempotency-Key", "kunci-test-0001")
      .send(payload);
    expect(res.status).toBe(501);
  });
});
