import { z } from "zod";
import { FOLLOW_UP_STATUSES } from "../enums.js";
import { cursorPageQuerySchema } from "./common.schema.js";

/**
 * F6 — rujuk balik & tindak lanjut 14 hari.
 * `due_at` dihitung SERVER dari `received_at_server + 14 hari`;
 * `decision_at_device` tetap cap waktu perangkat (BR-05).
 */

export const FOLLOW_UP_SOURCES = ["SERVED", "BACK_REFERRAL"] as const;
export type FollowUpSource = (typeof FOLLOW_UP_SOURCES)[number];

export const FOLLOW_UP_FINAL_STATUSES = [
  "DILAKSANAKAN",
  "TIDAK_DILAKSANAKAN",
] as const;

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus berformat YYYY-MM-DD.");

export const followUpSchema = z.object({
  id: z.string().uuid(),
  referral_id: z.string().uuid(),
  referral_code: z.string().nullable(),
  facility_id: z.string().uuid(),
  facility_code: z.string().nullable(),
  status: z.enum(FOLLOW_UP_STATUSES),
  due_at: z.string().datetime({ offset: true }),
  scheduled_date: dateOnlySchema.nullable(),
  control_date: dateOnlySchema.nullable(),
  instructions: z.string(),
  medication_plan: z.string().nullable(),
  notes: z.string().nullable(),
  source: z.enum(FOLLOW_UP_SOURCES),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  completed_at: z.string().datetime({ offset: true }).nullable(),
  completed_decision_at_device: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});
export type FollowUp = z.infer<typeof followUpSchema>;

/** RS membuat instruksi pasca-rawat/rujuk balik (status rujukan wajib SERVED). */
export const createFollowUpSchema = z.object({
  /** UUID klien agar antrean offline punya identitas stabil. */
  follow_up_id: z.string().uuid().optional(),
  instructions: z.string().trim().min(1).max(4000),
  medication_plan: z.string().trim().max(4000).optional(),
  control_date: dateOnlySchema.optional(),
  notes: z.string().trim().max(2000).optional(),
  decision_at_device: z.string().datetime({ offset: true }),
});
export type CreateFollowUpInput = z.infer<typeof createFollowUpSchema>;

/** Puskesmas asal menandai tindak lanjut selesai/tidak.
 * Status final yang sama bersifat idempoten; final berbeda -> 409. */
export const updateFollowUpSchema = z.object({
  status: z.enum(FOLLOW_UP_FINAL_STATUSES),
  notes: z.string().trim().max(2000).optional(),
  decision_at_device: z.string().datetime({ offset: true }),
});
export type UpdateFollowUpInput = z.infer<typeof updateFollowUpSchema>;

export const followUpQuerySchema = cursorPageQuerySchema.extend({
  status: z.enum(FOLLOW_UP_STATUSES).optional(),
  due: z.enum(["upcoming", "overdue"]).optional(),
});
export type FollowUpQuery = z.infer<typeof followUpQuerySchema>;

/**
 * Hitungan kartu Beranda yang SALING LEPAS:
 * aktif = DIPESAN & due_at >= now; jatuh_tempo = DIPESAN & due_at < now;
 * selesai = DILAKSANAKAN atau TIDAK_DILAKSANAKAN.
 */
export const followUpSummarySchema = z.object({
  aktif: z.number().int().min(0),
  jatuh_tempo: z.number().int().min(0),
  selesai: z.number().int().min(0),
});
export type FollowUpSummary = z.infer<typeof followUpSummarySchema>;
