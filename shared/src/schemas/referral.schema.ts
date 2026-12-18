import { z } from "zod";
import {
  REFERRAL_STATUSES,
  REJECTION_REASON_CODES,
  URGENCIES,
  WEATHER_CODES,
} from "../enums.js";
import { checkMinimumDataset } from "../constants/minimum-dataset.js";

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
    for (const issue of checkMinimumDataset(
      value as unknown as Record<string, unknown>,
      value.urgency,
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
  patient_id: z.string().uuid(),
  from_facility_code: z.string(),
  to_facility_code: z.string(),
  status: z.enum(REFERRAL_STATUSES),
  urgency: z.enum(URGENCIES),
  weather_code: z.enum(WEATHER_CODES),
  chief_complaint: z.string().nullable(),
  working_diagnosis: z.string().nullable(),
  icd10_code: z.string().nullable(),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
});
export type ReferralSummary = z.infer<typeof referralSummarySchema>;
