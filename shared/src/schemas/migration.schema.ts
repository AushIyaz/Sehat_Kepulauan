import { z } from "zod";

/** F10 dry-run/commit impor historis 12 bulan (BR-08 tetap terkunci). */
export const migrationDryRunRequestSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  period_months: z.number().int().min(1).max(12).default(12),
});
export type MigrationDryRunRequest = z.infer<typeof migrationDryRunRequestSchema>;

export const migrationAnomalySchema = z.object({
  row: z.number().int().min(1),
  field: z.string(),
  message: z.string(),
});
export type MigrationAnomaly = z.infer<typeof migrationAnomalySchema>;

/** Sampel audit aman: tanpa teks klinis bebas/PII identitas. */
export const migrationSampleRowSchema = z.object({
  row: z.number().int().min(1),
  referral_code: z.string().nullable(),
  from_facility_code: z.string().nullable(),
  to_facility_code: z.string().nullable(),
  urgency: z.string().nullable(),
  icd10_code: z.string().nullable(),
  status: z.string().nullable(),
});
export type MigrationSampleRow = z.infer<typeof migrationSampleRowSchema>;

export const migrationDryRunResponseSchema = z.object({
  batch_code: z.string(),
  total_rows: z.number().int().min(0),
  valid_rows: z.number().int().min(0),
  anomalies: z.array(migrationAnomalySchema),
  sample: z.array(migrationSampleRowSchema),
  dpia_approved: z.literal(false),
});
export type MigrationDryRunResponse = z.infer<
  typeof migrationDryRunResponseSchema
>;

export const migrationCommitRequestSchema = z.object({
  batch_code: z.string().min(1).max(64).optional(),
  csv: z.string().max(2_000_000).optional(),
});
export type MigrationCommitRequest = z.infer<typeof migrationCommitRequestSchema>;
