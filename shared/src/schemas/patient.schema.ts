import { z } from "zod";

/**
 * Pasien tanpa akun/login (AGENTS.md §2). Selama development HANYA data
 * sintetis; jangan tambahkan NIK/kontak nyata ke schema ini tanpa DPIA
 * (BR-08). `id` adalah UUID yang dibuat sisi klien agar relasi offline
 * tetap valid sebelum sinkronisasi (ADR-001).
 */
export const patientSummarySchema = z.object({
  id: z.string().uuid(),
  /** Kode lokal sintetis, cth. SYN-PKM-MLK-01-0001 — bukan NIK. */
  synthetic_code: z.string().min(1),
  age_years: z.number().int().min(0).max(130).nullable(),
  sex: z.enum(["L", "P"]).nullable(),
  village_code: z.string().nullable(),
});
export type PatientSummary = z.infer<typeof patientSummarySchema>;

export const createPatientSchema = z.object({
  /** UUID dibuat klien (offline-first), bukan auto-increment server. */
  patient_id: z.string().uuid(),
  synthetic_code: z.string().trim().min(3).max(64),
  age_years: z.number().int().min(0).max(130).optional(),
  sex: z.enum(["L", "P"]).optional(),
  village_code: z.string().max(64).optional(),
});
export type CreatePatientInput = z.infer<typeof createPatientSchema>;

/**
 * Cek kecocokan sebelum membuat pasien baru (antiduplikasi lokal).
 * Minimal `synthetic_code`, atau kombinasi usia + jenis kelamin + desa.
 */
export const matchCheckRequestSchema = z
  .object({
    synthetic_code: z.string().trim().min(1).max(64).optional(),
    age_years: z.number().int().min(0).max(130).optional(),
    sex: z.enum(["L", "P"]).optional(),
    village_code: z.string().max(64).optional(),
  })
  .refine(
    (v) =>
      v.synthetic_code !== undefined ||
      (v.age_years !== undefined &&
        v.sex !== undefined &&
        v.village_code !== undefined),
    {
      message:
        "Isi synthetic_code, atau kombinasi usia, jenis kelamin, dan desa.",
    },
  );
export type MatchCheckRequest = z.infer<typeof matchCheckRequestSchema>;

/** Respons match-check: kandidat duplikat yang sudah ada (boleh kosong). */
export const matchCheckResponseSchema = z.object({
  candidates: z.array(patientSummarySchema),
});
export type MatchCheckResponse = z.infer<typeof matchCheckResponseSchema>;

/** Penggabungan dua rekam pasien duplikat; rujukan ikut dipindah ke primer. */
export const mergePatientSchema = z
  .object({
    primary_patient_id: z.string().uuid(),
    duplicate_patient_id: z.string().uuid(),
    reason: z.string().trim().min(8).max(500),
    decision_at_device: z.string().datetime({ offset: true }),
  })
  .refine((v) => v.primary_patient_id !== v.duplicate_patient_id, {
    message: "Pasien primer dan duplikat tidak boleh sama.",
    path: ["duplicate_patient_id"],
  });
export type MergePatientInput = z.infer<typeof mergePatientSchema>;

export const mergePatientResponseSchema = z.object({
  primary_patient_id: z.string().uuid(),
  merged_patient_id: z.string().uuid(),
  referrals_reassigned: z.number().int().min(0),
});
export type MergePatientResponse = z.infer<typeof mergePatientResponseSchema>;
