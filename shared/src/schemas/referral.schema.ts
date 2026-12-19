import { z } from "zod";
import {
  REFERRAL_STATUSES,
  REJECTION_REASON_CODES,
  ROLES,
  URGENCIES,
  WEATHER_CODES,
} from "../enums.js";
import { checkMinimumDataset } from "../constants/minimum-dataset.js";
import { followUpSchema } from "./followUp.schema.js";

const facilityCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9][A-Z0-9-]{2,63}$/, "Kode fasilitas tidak valid (cth. PKM-MLK-01).");

const optionalClinicalText = (max: number) =>
  z.string().trim().min(1).max(max).optional();

/**
 * Payload pembuatan rujukan dari PUSKESMAS (Iterasi 1, schema Gate 0).
 *
 * - `referral_id` dan `patient_id` adalah UUID yang dibuat sisi klien
 *   (bukan auto-increment server) agar relasi offline tetap valid.
 * - `from_facility_code`/`to_facility_code` dipetakan server ke FK
 *   `facilities.id` lewat kolom unik `facilities.code`.
 * - Kelengkapan 12 elemen minimum mengikuti flag di
 *   `constants/minimum-dataset.ts`: rujukan normal wajib lengkap;
 *   urgensi `GAWAT_DARURAT` memakai override darurat F4 (BR-03) —
 *   elemen yang belum wajib menyusul via supplement.
 * - `received_at_server` TIDAK dikirim klien; diisi server (BR-05).
 *   Field tak dikenal (termasuk received_at_server kiriman klien)
 *   dibuang Zod dan tidak pernah dipercaya.
 */
export const createReferralSchema = z
  .object({
    referral_id: z.string().uuid(),
    patient_id: z.string().uuid(),
    from_facility_code: facilityCodeSchema,
    to_facility_code: facilityCodeSchema,
    urgency: z.enum(URGENCIES),
    /**
     * F4 "Kirim Dulu, Data Menyusul" (BR-03). Hanya boleh true bila
     * urgency GAWAT_DARURAT; elemen non-vital boleh kosong dan menyusul.
     */
    is_emergency_override: z.boolean().default(false),
    age_years: z.number().int().min(0).max(130).optional(),
    sex: z.enum(["L", "P"]).optional(),
    chief_complaint: optionalClinicalText(2000),
    working_diagnosis: optionalClinicalText(2000),
    icd10_code: z
      .string()
      .trim()
      .regex(/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/, "Kode ICD-10 tidak valid.")
      .optional(),
    vital_signs: optionalClinicalText(2000),
    treatments_given: optionalClinicalText(2000),
    referral_reason: optionalClinicalText(2000),
    weather_code: z.enum(WEATHER_CODES).default("NORMAL"),
    decision_at_device: z.string().datetime({ offset: true }),
  })
  .superRefine((value, ctx) => {
    if (value.from_facility_code === value.to_facility_code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to_facility_code"],
        message:
          "Fasilitas tujuan tidak boleh sama dengan fasilitas perujuk.",
      });
    }
    if (value.is_emergency_override && value.urgency !== "GAWAT_DARURAT") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["urgency"],
        message:
          "Mode darurat (kirim dulu, data menyusul) hanya untuk urgensi GAWAT_DARURAT.",
      });
    }
    // Bypass 12 elemen hanya dengan toggle darurat eksplisit; GAWAT_DARURAT
    // tanpa override tetap wajib lengkap.
    for (const issue of checkMinimumDataset(
      value as unknown as Record<string, unknown>,
      value.is_emergency_override ? "GAWAT_DARURAT" : "RUTIN",
    )) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: issue.message,
      });
    }
  });
export type CreateReferralInput = z.infer<typeof createReferralSchema>;

/**
 * Penolakan RS (BR-03/BR-04): wajib kode alasan DAN alternatif.
 * `OTHER_WITH_NOTE` wajib catatan. Schema ini memeriksa bagian yang
 * murni dari payload; larangan menolak rujukan `GAWAT_DARURAT` (F4)
 * diperiksa service terhadap urgensi tersimpan, bukan dari schema ini.
 */
export const rejectReferralSchema = z
  .object({
    reason_code: z.enum(REJECTION_REASON_CODES),
    alternative: z.string().trim().min(1).max(2000),
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reason_code === "OTHER_WITH_NOTE" && !value.note) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["note"],
        message:
          "Alasan OTHER_WITH_NOTE wajib disertai catatan penjelasan.",
      });
    }
  });
export type RejectReferralInput = z.infer<typeof rejectReferralSchema>;

/**
 * Perubahan status rujukan oleh RS/transport. Bila status `REJECTED`,
 * kode alasan + alternatif (+ catatan untuk OTHER_WITH_NOTE) wajib —
 * divalidasi di sini dan ditegakkan ulang di DB (BR-04).
 */
export const referralStatusUpdateSchema = z
  .object({
    status: z.enum(REFERRAL_STATUSES),
    rejection_reason_code: z.enum(REJECTION_REASON_CODES).optional(),
    rejection_alternative: z.string().trim().min(1).max(2000).optional(),
    rejection_note: z.string().trim().min(1).max(2000).optional(),
    decision_at_device: z.string().datetime({ offset: true }),
  })
  .superRefine((value, ctx) => {
    if (value.status !== "REJECTED") return;
    if (!value.rejection_reason_code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejection_reason_code"],
        message: "Penolakan wajib mengisi kode alasan penolakan.",
      });
    }
    if (!value.rejection_alternative) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejection_alternative"],
        message: "Penolakan wajib mengisi alternatif (fasilitas/jalur lain).",
      });
    }
    if (
      value.rejection_reason_code === "OTHER_WITH_NOTE" &&
      !value.rejection_note
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejection_note"],
        message:
          "Alasan OTHER_WITH_NOTE wajib disertai catatan penjelasan.",
      });
    }
  });
export type ReferralStatusUpdateInput = z.infer<
  typeof referralStatusUpdateSchema
>;
/** Alias nama PATCH status. */
export const updateReferralStatusSchema = referralStatusUpdateSchema;

/**
 * Supplement F4: melengkapi data rujukan darurat yang dikirim lebih dulu.
 * Minimal satu field klinis/demografi harus terisi.
 */
export const supplementReferralSchema = z
  .object({
    age_years: z.number().int().min(0).max(130).optional(),
    sex: z.enum(["L", "P"]).optional(),
    chief_complaint: optionalClinicalText(2000),
    working_diagnosis: optionalClinicalText(2000),
    icd10_code: z
      .string()
      .trim()
      .regex(/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/, "Kode ICD-10 tidak valid.")
      .optional(),
    vital_signs: optionalClinicalText(2000),
    treatments_given: optionalClinicalText(2000),
    referral_reason: optionalClinicalText(2000),
    decision_at_device: z.string().datetime({ offset: true }),
  })
  .superRefine((value, ctx) => {
    const clinicalFields = [
      value.age_years,
      value.sex,
      value.chief_complaint,
      value.working_diagnosis,
      value.icd10_code,
      value.vital_signs,
      value.treatments_given,
      value.referral_reason,
    ];
    if (clinicalFields.every((field) => field === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Supplement harus mengisi minimal satu elemen data rujukan.",
      });
    }
  });
export type SupplementReferralInput = z.infer<typeof supplementReferralSchema>;

export const referralSummarySchema = z.object({
  id: z.string().uuid(),
  referral_code: z.string(),
  patient_id: z.string().uuid(),
  from_facility_code: z.string(),
  to_facility_code: z.string(),
  status: z.enum(REFERRAL_STATUSES),
  urgency: z.enum(URGENCIES),
  is_emergency_override: z.boolean(),
  weather_code: z.enum(WEATHER_CODES),
  chief_complaint: z.string().nullable(),
  working_diagnosis: z.string().nullable(),
  icd10_code: z.string().nullable(),
  clinical_completeness_pct: z.number().int().min(0).max(100),
  missing_fields_count: z.number().int().min(0),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
});
export type ReferralSummary = z.infer<typeof referralSummarySchema>;

/** Riwayat transisi status (append per perubahan, untuk OperationsScreen). */
export const referralStatusHistorySchema = z.object({
  id: z.string().uuid(),
  from_status: z.enum(REFERRAL_STATUSES).nullable(),
  to_status: z.enum(REFERRAL_STATUSES),
  actor_role: z.enum(ROLES).nullable(),
  note: z.string().nullable(),
  received_at_server: z.string().datetime({ offset: true }),
});
export type ReferralStatusHistory = z.infer<typeof referralStatusHistorySchema>;

/** Field terstruktur ringkasan klinis (tanpa PII identitas). */
export const clinicalSummaryStructuredSchema = z.object({
  chief_complaint: z.string().max(2000).optional(),
  working_diagnosis: z.string().max(2000).optional(),
  vital_signs: z.string().max(2000).optional(),
  treatments_given: z.string().max(2000).optional(),
});
export type ClinicalSummaryStructured = z.infer<
  typeof clinicalSummaryStructuredSchema
>;

/** Ringkasan klinis tersimpan (clinical_summaries, satu per rujukan). */
export const clinicalSummarySchema = z.object({
  id: z.string().uuid(),
  referral_id: z.string().uuid(),
  author_user_id: z.string().uuid().nullable(),
  summary: z.string(),
  icd10_code: z.string().nullable(),
  structured: clinicalSummaryStructuredSchema.nullable(),
  version: z.number().int().min(1),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});
export type ClinicalSummary = z.infer<typeof clinicalSummarySchema>;

/**
 * PUT ringkasan klinis (RS tujuan). `base_version` opsional: bila dikirim
 * dan tidak sama dengan versi server -> 409 (benturan edit lintas perangkat).
 */
export const upsertClinicalSummarySchema = z.object({
  summary: z.string().trim().min(1).max(8000),
  icd10_code: z
    .string()
    .trim()
    .regex(/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/, "Kode ICD-10 tidak valid.")
    .optional(),
  structured: clinicalSummaryStructuredSchema.optional(),
  base_version: z.number().int().min(1).optional(),
  decision_at_device: z.string().datetime({ offset: true }),
});
export type UpsertClinicalSummaryInput = z.infer<
  typeof upsertClinicalSummarySchema
>;

/** Prefill otomatis dari rujukan + demografi pasien (tanpa gawai pasien, BR-06). */
export const clinicalSummaryPrefillSchema = z.object({
  summary: z.string(),
  icd10_code: z.string().nullable(),
  structured: clinicalSummaryStructuredSchema,
  sources: z.array(z.string()),
  prefill_at: z.string().datetime({ offset: true }),
});
export type ClinicalSummaryPrefill = z.infer<
  typeof clinicalSummaryPrefillSchema
>;

/** Detail rujukan lengkap + kelengkapan + riwayat. */
export const referralDetailSchema = referralSummarySchema.extend({
  from_facility_id: z.string().uuid(),
  to_facility_id: z.string().uuid(),
  age_years: z.number().int().min(0).max(130).nullable(),
  sex: z.enum(["L", "P"]).nullable(),
  vital_signs: z.string().nullable(),
  treatments_given: z.string().nullable(),
  referral_reason: z.string().nullable(),
  clinical_notes: z.string().nullable(),
  missing_fields_pending: z.array(z.string()),
  clinical_completeness_pct: z.number().int().min(0).max(100),
  rejection_reason_code: z.enum(REJECTION_REASON_CODES).nullable(),
  rejection_alternative: z.string().nullable(),
  rejection_note: z.string().nullable(),
  confirmed_at: z.string().datetime({ offset: true }).nullable(),
  arrived_at: z.string().datetime({ offset: true }).nullable(),
  served_at: z.string().datetime({ offset: true }).nullable(),
  /** Selisih menit dari decision_at_device (atau received_at_server bila jam
   * perangkat meleset) ke served_at; selalu >= 0. */
  wait_time_minutes: z.number().int().min(0).nullable(),
  clinical_summaries: z.array(clinicalSummarySchema),
  follow_ups: z.array(followUpSchema),
  status_history: z.array(referralStatusHistorySchema),
});
export type ReferralDetail = z.infer<typeof referralDetailSchema>;

/** Satu baris OperationsScreen RS: penolakan + riwayat status faskes sendiri. */
export const referralOperationsEntrySchema = z.object({
  referral_id: z.string().uuid(),
  referral_code: z.string(),
  status: z.enum(REFERRAL_STATUSES),
  urgency: z.enum(URGENCIES),
  is_emergency_override: z.boolean(),
  rejection_reason_code: z.enum(REJECTION_REASON_CODES).nullable(),
  rejection_alternative: z.string().nullable(),
  rejection_note: z.string().nullable(),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  last_event_at: z.string().datetime({ offset: true }),
  events: z.array(referralStatusHistorySchema),
});
export type ReferralOperationsEntry = z.infer<
  typeof referralOperationsEntrySchema
>;

/** Filter daftar rujukan (paginasi kursor). */
export const referralListQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(REFERRAL_STATUSES).optional(),
  urgency: z.enum(URGENCIES).optional(),
});
export type ReferralListQuery = z.infer<typeof referralListQuerySchema>;

/** Ringkasan beranda PUSKESMAS (hari ini + perlu dilengkapi). */
export const referralCountsSchema = z.object({
  today_total: z.number().int().min(0),
  perlu_dilengkapi: z.number().int().min(0),
  by_status: z.record(z.string(), z.number().int().min(0)),
});
export type ReferralCounts = z.infer<typeof referralCountsSchema>;
