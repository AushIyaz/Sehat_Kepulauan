import { z } from "zod";
import {
  REFERRAL_STATUSES,
  TRANSPORT_STATUSES,
  WEATHER_CODES,
} from "../enums.js";
import { cursorPageQuerySchema, deviceDecisionSchema } from "./common.schema.js";

/**
 * F12 — koordinasi transportasi laut manual (BR-07).
 * Semua kontrak di sini OPERASIONAL: tidak ada field klinis/PII pasien.
 */

export const TRANSPORT_DELAY_CATEGORIES = [
  "NONE",
  "WEATHER",
  "OPERATIONAL",
] as const;
export type TransportDelayCategory =
  (typeof TRANSPORT_DELAY_CATEGORIES)[number];

/** Pembaruan dari peran TRANSPORT: status/posisi/ETA/cuaca. */
export const createTransportUpdateSchema = z
  .object({
    client_mutation_id: z.string().min(8).max(128),
    referral_id: z.string().uuid(),
    vehicle_code: z.string().max(64).optional(),
    status: z.enum(TRANSPORT_STATUSES),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    eta_at: z.string().datetime({ offset: true }).optional(),
    scheduled_at: z.string().datetime({ offset: true }).optional(),
    departed_at: z.string().datetime({ offset: true }).optional(),
    weather_code: z.enum(WEATHER_CODES).default("NORMAL"),
    note: z.string().max(2000).optional(),
  })
  .merge(deviceDecisionSchema);
export type CreateTransportUpdateInput = z.infer<
  typeof createTransportUpdateSchema
>;

export const transportUpdateSummarySchema = z.object({
  id: z.string().uuid(),
  referral_id: z.string().uuid(),
  referral_code: z.string().nullable(),
  vehicle_code: z.string().nullable(),
  status: z.enum(TRANSPORT_STATUSES),
  weather_code: z.enum(WEATHER_CODES),
  delay_category: z.enum(TRANSPORT_DELAY_CATEGORIES),
  operational_delay_minutes: z.number().int().min(0),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  note: z.string().nullable(),
  eta_at: z.string().datetime({ offset: true }).nullable(),
  scheduled_at: z.string().datetime({ offset: true }).nullable(),
  departed_at: z.string().datetime({ offset: true }).nullable(),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
});
export type TransportUpdateSummary = z.infer<
  typeof transportUpdateSummarySchema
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

/** Riwayat perjalanan selesai/dibatalkan (tetap tanpa data klinis). */
export const transportHistoryItemSchema = z.object({
  referral_id: z.string().uuid(),
  referral_code: z.string(),
  referral_status: z.enum(REFERRAL_STATUSES),
  transport_status: z.enum(TRANSPORT_STATUSES),
  weather_code: z.enum(WEATHER_CODES),
  delay_category: z.enum(TRANSPORT_DELAY_CATEGORIES),
  operational_delay_minutes: z.number().int().min(0),
  departed_at: z.string().datetime({ offset: true }).nullable(),
  eta_at: z.string().datetime({ offset: true }).nullable(),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  updated_at: z.string().datetime({ offset: true }),
});
export type TransportHistoryItem = z.infer<typeof transportHistoryItemSchema>;

export const transportHistoryQuerySchema = cursorPageQuerySchema;
export type TransportHistoryQuery = z.infer<typeof transportHistoryQuerySchema>;
