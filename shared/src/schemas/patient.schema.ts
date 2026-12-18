import { z } from "zod";

/**
 * Pasien tanpa akun/login (AGENTS.md §2). Selama development HANYA data
 * sintetis; NIK/kontak nyata tidak boleh di-commit (BR-08).
 * `id` adalah UUID buatan klien agar relasi offline tetap valid
 * sebelum sinkronisasi (ADR-001).
 */

const nikSchema = z
  .string()
  .trim()
  .regex(/^\d{16}$/, "NIK harus 16 digit angka.");
const contactSchema = z.string().trim().min(6).max(64);
const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus berformat YYYY-MM-DD.");
const fullNameSchema = z.string().trim().min(2).max(200);
const sexSchema = z.enum(["L", "P"]);

/** Ringkasan pasien yang AMAN ditampilkan: PII selalu tersamar. */
export const patientSummarySchema = z.object({
  id: z.string().uuid(),
  synthetic_code: z.string().min(1),
  full_name: z.string().nullable(),
  age_years: z.number().int().min(0).max(130).nullable(),
  birth_date: dateOnlySchema.nullable(),
  sex: sexSchema.nullable(),
  village_code: z.string().nullable(),
  is_temp_id: z.boolean(),
  nik_masked: z.string().nullable(),
  contact_masked: z.string().nullable(),
  /** Skor & alasan kemiripan hanya pada respons match-check. */
  match_score: z.number().min(0).max(1).optional(),
  match_reasons: z.array(z.string()).optional(),
});
export type PatientSummary = z.infer<typeof patientSummarySchema>;

/** Detail pasien: field administratif, TANPA NIK/kontak mentah. */
export const patientDetailSchema = patientSummarySchema.extend({
  origin_facility_code: z.string().nullable(),
  merged_into_id: z.string().uuid().nullable(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});
export type PatientDetail = z.infer<typeof patientDetailSchema>;

export const createPatientSchema = z
  .object({
    /** UUID dibuat klien (offline-first), bukan auto-increment server. */
    patient_id: z.string().uuid(),
    /** Opsional: server membuat kode sintetis bila tidak dikirim. */
    synthetic_code: z.string().trim().min(3).max(64).optional(),
    full_name: fullNameSchema,
    /** Dienkripsi AES-256-GCM di server; hash HMAC untuk pencocokan. */
    nik: nikSchema.optional(),
    contact: contactSchema.optional(),
    birth_date: dateOnlySchema.optional(),
    age_years: z.number().int().min(0).max(130).optional(),
    sex: sexSchema.optional(),
    village_code: z.string().max(64).optional(),
    /** ID sementara: dipakai saat pasien gawat belum membawa NIK. */
    temp_id_flag: z.boolean().default(false),
    decision_at_device: z.string().datetime({ offset: true }),
  })
  .superRefine((value, ctx) => {
    if (value.temp_id_flag && value.nik) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nik"],
        message: "ID sementara tidak boleh disertai NIK; lengkapi identitas setelah stabil.",
      });
    }
    if (
      !value.temp_id_flag &&
      !value.nik &&
      value.birth_date === undefined &&
      value.age_years === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nik"],
        message:
          "Isi NIK, atau tanggal lahir/perkiraan usia, atau aktifkan ID sementara.",
      });
    }
  });
export type CreatePatientInput = z.infer<typeof createPatientSchema>;

/**
 * Cek kecocokan sebelum membuat pasien baru (antiduplikasi, US-PKM-01).
 * Dua faktor: NIK (bila ada) dan kemiripan nama + tanggal lahir/usia + desa.
 */
export const matchCheckRequestSchema = z
  .object({
    full_name: fullNameSchema,
    nik: nikSchema.optional(),
    birth_date: dateOnlySchema.optional(),
    age_years: z.number().int().min(0).max(130).optional(),
    sex: sexSchema.optional(),
    village_code: z.string().max(64).optional(),
    exclude_patient_id: z.string().uuid().optional(),
  })
  .refine(
    (v) => v.nik !== undefined || v.birth_date !== undefined || v.age_years !== undefined,
    {
      message: "Isi NIK atau tanggal lahir/perkiraan usia untuk pencocokan.",
      path: ["nik"],
    },
  );
export type MatchCheckRequest = z.infer<typeof matchCheckRequestSchema>;

/** Respons match-check: kandidat duplikat terurut skor (boleh kosong). */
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
