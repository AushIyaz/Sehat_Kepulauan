import { describe, expect, it } from "vitest";
import {
  MINIMUM_DATASET,
  MINIMUM_DATA_ELEMENTS_12,
  createReferralSchema,
  rejectReferralSchema,
  referralStatusUpdateSchema,
  successListSchema,
  referralSummarySchema,
  mfaVerifyRequestSchema,
  tokenResponseSchema,
} from "../index.js";

const decision = "2026-01-01T08:00:00+09:00";
const referralId = "11111111-1111-4111-8111-111111111111";
const patientId = "22222222-2222-4222-8222-222222222222";

/** Rujukan normal lengkap 12 elemen (data sintetis). */
const completeNormalReferral = {
  referral_id: referralId,
  patient_id: patientId,
  from_facility_code: "PKM-MLK-01",
  to_facility_code: "RSU-MLK-01",
  urgency: "RUTIN",
  age_years: 54,
  sex: "P",
  chief_complaint: "Nyeri dada sejak 30 menit (sintetis)",
  working_diagnosis: "Nyeri dada tak terinci (sintetis)",
  icd10_code: "R07.9",
  vital_signs: "TD 120/80 mmHg, SpO2 98% (sintetis)",
  treatments_given: "Oksigen dan monitor (sintetis)",
  referral_reason: "Perlu evaluasi jantung di RS (sintetis)",
  decision_at_device: decision,
} as const;

/** Inti minimal darurat F4: hanya elemen requiredEmergencyOverride. */
const minimalEmergencyReferral = {
  referral_id: referralId,
  patient_id: patientId,
  from_facility_code: "PKM-MLK-01",
  to_facility_code: "RSU-MLK-01",
  urgency: "GAWAT_DARURAT",
  is_emergency_override: true,
  decision_at_device: decision,
} as const;

describe("skema bersama (Gate 0)", () => {
  it("payload rujukan normal lengkap valid dan memisahkan cap waktu perangkat", () => {
    const parsed = createReferralSchema.parse(completeNormalReferral);
    expect(parsed.decision_at_device).toBe(decision);
    expect(parsed.weather_code).toBe("NORMAL");
    expect(parsed).not.toHaveProperty("received_at_server");
  });

  it("12 elemen wajib untuk rujukan normal, override darurat F4 lebih ramping", () => {
    expect(MINIMUM_DATASET).toHaveLength(12);
    expect(MINIMUM_DATA_ELEMENTS_12).toBe(MINIMUM_DATASET);
    const emergencyRequired = MINIMUM_DATASET.filter(
      (e) => e.requiredEmergencyOverride,
    );
    expect(emergencyRequired).toHaveLength(6);
    expect(MINIMUM_DATASET.every((e) => e.requiredNormal)).toBe(true);

    // Normal tanpa tanda vital harus gagal.
    const { vital_signs: _vital, ...normalTanpaVital } =
      completeNormalReferral;
    expect(() => createReferralSchema.parse(normalTanpaVital)).toThrow();

    // Darurat F4 hanya dengan 6 elemen inti harus lolos.
    expect(
      createReferralSchema.parse(minimalEmergencyReferral).urgency,
    ).toBe("GAWAT_DARURAT");

    // GAWAT_DARURAT tanpa toggle override eksplisit tetap wajib lengkap.
    const { is_emergency_override: _flag, ...emergencyTanpaToggle } =
      minimalEmergencyReferral;
    expect(() =>
      createReferralSchema.parse(emergencyTanpaToggle),
    ).toThrow();

    // Darurat tetap gagal bila elemen override wajib tidak ada.
    const { to_facility_code: _to, ...emergencyTanpaTujuan } =
      minimalEmergencyReferral;
    expect(() =>
      createReferralSchema.parse(emergencyTanpaTujuan),
    ).toThrow();
  });

  it("penolakan wajib kode alasan dan alternatif (BR-04)", () => {
    expect(() =>
      rejectReferralSchema.parse({ reason_code: "BED_FULL" }),
    ).toThrow();
    expect(
      rejectReferralSchema.parse({
        reason_code: "BED_FULL",
        alternative: "RSU-MLK-02 (sintetis)",
      }),
    ).toBeTruthy();
    // OTHER_WITH_NOTE wajib catatan penjelasan.
    expect(() =>
      rejectReferralSchema.parse({
        reason_code: "OTHER_WITH_NOTE",
        alternative: "RSU-MLK-02 (sintetis)",
      }),
    ).toThrow();
    // Status REJECTED lewat PATCH status juga wajib keduanya.
    expect(() =>
      referralStatusUpdateSchema.parse({
        status: "REJECTED",
        rejection_reason_code: "BED_FULL",
        decision_at_device: decision,
      }),
    ).toThrow();
  });

  it("kontrak auth F8: purpose token terbatas & recovery code diterima", () => {
    expect(mfaVerifyRequestSchema.parse({ otp_code: "123456" })).toBeTruthy();
    expect(
      mfaVerifyRequestSchema.parse({ otp_code: "AB12-CD34-EF56-GH78-IJ90" }),
    ).toBeTruthy();
    const parsed = tokenResponseSchema.parse({
      access_token: null,
      refresh_token: null,
      token_type: "Bearer",
      expires_in_minutes: 5,
      mfa_required: true,
      token_purpose: "MFA_CHALLENGE",
      challenge_token: "token-challenge-sintetis",
      enrollment_token: null,
      mfa_challenge_id: "11111111-1111-4111-8111-111111111111",
      user: {
        id: "22222222-2222-4222-8222-222222222222",
        username: "syn.rs01",
        role: "RS",
        facility_id: null,
        facility_type: null,
        facility_code: null,
        mfa_enabled: true,
      },
    });
    expect(parsed.token_purpose).toBe("MFA_CHALLENGE");
    expect(parsed.challenge_token).not.toBeNull();
  });

  it("envelope sukses daftar memakai data + pagination kursor", () => {
    const parsed = successListSchema(referralSummarySchema).parse({
      data: [],
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
    expect(parsed.data).toEqual([]);
    expect(parsed.pagination.hasMore).toBe(false);
  });
});
