import { z } from "zod";
import {
  REFERRAL_STATUSES,
  TRANSPORT_STATUSES,
  WEATHER_CODES,
} from "../enums.js";
import { deviceDecisionSchema } from "./common.schema.js";

/** Pembaruan transport dari peran TRANSPORT (Iterasi 1, stub validasi). */
export const createTransportUpdateSchema = z
  .object({
    client_mutation_id: z.string().min(8).max(128),
    referral_id: z.string().uuid(),
    vehicle_code: z.string().max(64).optional(),
    status: z.enum(TRANSPORT_STATUSES),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    note: z.string().max(2000).optional(),
  })
  .merge(deviceDecisionSchema);
export type CreateTransportUpdateInput = z.infer<
  typeof createTransportUpdateSchema
>;

/**
 * Ringkasan penugasan untuk peran TRANSPORT (guardrail US-TRP-01):
 * hanya data operasional penjemputan — TANPA data klinis
 * (keluhan, diagnosis, tanda vital tidak ada di daftar field ini;
 * `.strict()` menolak field klinis yang diselipkan).
 */
export const transportAssignmentSummarySchema = z
  .object({
    id: z.string().uuid(),
    referral_id: z.string().uuid(),
    /** Kode rujukan manusiawi (bukan potongan UUID) untuk UI Transport. */
    referral_code: z.string(),
    status: z.enum(REFERRAL_STATUSES),
    from_facility_code: z.string(),
    to_facility_code: z.string(),
    weather_code: z.enum(WEATHER_CODES),
    scheduled_at: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type TransportAssignmentSummary = z.infer<
  typeof transportAssignmentSummarySchema
>;
