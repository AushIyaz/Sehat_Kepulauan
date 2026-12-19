import { z } from "zod";
import {
  CONFLICT_TYPES,
  REFERRAL_STATUSES,
  TRANSPORT_STATUSES,
  URGENCIES,
  WEATHER_CODES,
} from "../enums.js";
import { MAX_SYNC_PUSH_ITEMS } from "../constants.js";
import {
  cursorPageQuerySchema,
  successListSchema,
} from "./common.schema.js";
import { clinicalSummarySchema } from "./referral.schema.js";
import { followUpSchema } from "./followUp.schema.js";
import {
  TRANSPORT_DELAY_CATEGORIES,
} from "./transport.schema.js";

/**
 * Kontrak sinkronisasi F7. Antrean `sync_queue` hidup HANYA di IndexedDB
 * klien (AGENTS.md §1); server menerima batch push, mencatat konflik ke
 * `sync_conflicts`, dan melayani pull inkremental per kursor.
 */

export const SYNC_ENTITY_TYPES = [
  "PATIENT",
  "REFERRAL",
  "CLINICAL_SUMMARY",
  "FOLLOW_UP",
  "TRANSPORT_UPDATE",
] as const;
export type SyncEntityType = (typeof SYNC_ENTITY_TYPES)[number];

export const SYNC_OPERATIONS = [
  "CREATE",
  "UPDATE",
  "UPDATE_STATUS",
  "SUPPLEMENT",
  "MERGE",
] as const;
export type SyncOperation = (typeof SYNC_OPERATIONS)[number];

/** Satu item antrean offline yang dikirim dalam batch push. */
export const syncPushItemSchema = z.object({
  client_mutation_id: z.string().min(8).max(128),
  idempotency_key: z.string().min(8).max(128),
  entity_type: z.enum(SYNC_ENTITY_TYPES),
  operation: z.enum(SYNC_OPERATIONS),
  /** UUID entitas dari perangkat (patient_id / referral_id). */
  entity_id: z.string().uuid(),
  decision_at_device: z.string().datetime({ offset: true }),
  /** Payload entitas tervalidasi schema masing-masing di service. */
  payload: z.record(z.string(), z.unknown()),
});
export type SyncPushItem = z.infer<typeof syncPushItemSchema>;

export const syncPushRequestSchema = z.object({
  device_id: z.string().uuid(),
  items: z.array(syncPushItemSchema).min(1).max(MAX_SYNC_PUSH_ITEMS),
});
export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;

/** Hasil per item batch push: diterima server atau tercatat konflik. */
export const syncPushResultSchema = z.object({
  client_mutation_id: z.string(),
  entity_id: z.string().uuid(),
  accepted: z.boolean(),
  server_status: z.enum(REFERRAL_STATUSES).nullable(),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  conflict_type: z.enum(CONFLICT_TYPES).nullable(),
  message: z.string().nullable(),
});
export type SyncPushResult = z.infer<typeof syncPushResultSchema>;

export const syncPushResponseSchema = z.object({
  accepted_count: z.number().int().min(0),
  conflict_count: z.number().int().min(0),
  results: z.array(syncPushResultSchema),
  server_time: z.string().datetime({ offset: true }),
});
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;

/** Query pull: paginasi kursor + perangkat peminta (untuk audit SYNC_PULL). */
export const syncPullQuerySchema = cursorPageQuerySchema.extend({
  device_id: z.string().uuid().optional(),
});
export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;

/**
 * Item pull inkremental. Field klinis/PII hanya dikirim ke peran klinis
 * berhak; untuk TRANSPORT SEMUA field di bawah `updated_at` dihilangkan
 * (hanya operasional + referral_code).
 */
export const syncPullItemSchema = z.object({
  id: z.string().uuid(),
  referral_code: z.string(),
  status: z.enum(REFERRAL_STATUSES),
  urgency: z.enum(URGENCIES),
  is_emergency_override: z.boolean(),
  weather_code: z.enum(WEATHER_CODES),
  from_facility_code: z.string(),
  to_facility_code: z.string(),
  clinical_completeness_pct: z.number().int().min(0).max(100),
  decision_at_device: z.string().datetime({ offset: true }),
  received_at_server: z.string().datetime({ offset: true }).nullable(),
  updated_at: z.string().datetime({ offset: true }),
  // --- hanya untuk PUSKESMAS/RS/DINKES ---
  patient_id: z.string().uuid().optional(),
  chief_complaint: z.string().nullable().optional(),
  working_diagnosis: z.string().nullable().optional(),
  icd10_code: z.string().nullable().optional(),
  /** F5/F6: tidak pernah ada untuk TRANSPORT. */
  clinical_summary: clinicalSummarySchema.nullable().optional(),
  follow_ups: z.array(followUpSchema).optional(),
  /** F12: info operasional transport terbaru (tanpa data klinis). */
  transport_latest: z
    .object({
      status: z.enum(TRANSPORT_STATUSES),
      weather_code: z.enum(WEATHER_CODES),
      delay_category: z.enum(TRANSPORT_DELAY_CATEGORIES),
      operational_delay_minutes: z.number().int().min(0),
      eta_at: z.string().datetime({ offset: true }).nullable(),
      received_at_server: z.string().datetime({ offset: true }).nullable(),
    })
    .optional(),
});
export type SyncPullItem = z.infer<typeof syncPullItemSchema>;

/** Respons pull: envelope daftar perubahan (paginasi kursor). */
export const syncPullResponseSchema = successListSchema(syncPullItemSchema);
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;

export const SYNC_RESOLUTION_STRATEGIES = [
  "KEEP_SERVER",
  "ACCEPT_CLIENT",
  "FIELD_MERGE",
] as const;
export type SyncResolutionStrategy =
  (typeof SYNC_RESOLUTION_STRATEGIES)[number];

/** Ringkasan konflik untuk GET /sync/conflicts (tanpa payload mentah). */
export const syncConflictSummarySchema = z.object({
  id: z.string().uuid(),
  entity_type: z.string(),
  entity_id: z.string().nullable(),
  conflict_type: z.enum(CONFLICT_TYPES),
  resolution_status: z.string(),
  resolution_strategy: z.enum(SYNC_RESOLUTION_STRATEGIES).nullable(),
  resolved_at: z.string().datetime({ offset: true }).nullable(),
  /** Nama field berbeda saja (tanpa nilai/PII). */
  fields: z.array(z.string()),
  received_at_server: z.string().datetime({ offset: true }),
});
export type SyncConflictSummary = z.infer<typeof syncConflictSummarySchema>;

/** Resolusi manual konflik oleh DINKES (Idempotency-Key wajib di route). */
export const resolveSyncConflictSchema = z.object({
  strategy: z.enum(SYNC_RESOLUTION_STRATEGIES),
  /** Untuk FIELD_MERGE: nama field yang diambil dari sisi klien. */
  fields: z.array(z.string().min(1).max(64)).max(20).optional(),
  note: z.string().trim().max(500).optional(),
  decision_at_device: z.string().datetime({ offset: true }),
});
export type ResolveSyncConflictInput = z.infer<
  typeof resolveSyncConflictSchema
>;
