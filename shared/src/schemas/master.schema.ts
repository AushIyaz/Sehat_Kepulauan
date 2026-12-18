import { z } from "zod";

/**
 * Data master ringkas untuk cache PWA (ETag/If-None-Match).
 * Tidak ada PII pasien di sini; aman di-cache di perangkat.
 */
export const facilitySchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  facility_type: z.enum(["PUSKESMAS", "RS", "DINKES"]),
  island: z.string().nullable(),
  is_active: z.boolean(),
});
export type Facility = z.infer<typeof facilitySchema>;

export const villageSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  district: z.string().nullable(),
  island: z.string().nullable(),
  facility_id: z.string().uuid().nullable(),
});
export type Village = z.infer<typeof villageSchema>;

export const icd10CodeSchema = z.object({
  code: z.string(),
  description: z.string(),
});
export type Icd10Code = z.infer<typeof icd10CodeSchema>;
