import { z } from "zod";
import { CONFLICT_TYPES, REFERRAL_STATUSES } from "../enums.js";
import { MAX_SYNC_PUSH_ITEMS } from "../constants.js";
import {
  cursorPageQuerySchema,
  successListSchema,
} from "./common.schema.js";
import { referralSummarySchema } from "./referral.schema.js";

/**
 * Kontrak sinkronisasi Gate 0 (schema saja — service sync Iterasi 1
 * menyusul). Antrean `sync_queue` hidup HANYA di IndexedDB klien
 * (AGENTS.md §1); server hanya menerima batch push dan mencatat konflik
 * ke `sync_conflicts`. Batas murid HTTP 50 KB tetap berlaku di server.
 */

export const SYNC_ENTITY_TYPES = [
  "PATIENT",
  "REFERRAL",
  "TRANSPORT_UPDATE",
] as const;
export type SyncEntityType = (typeof SYNC_ENTITY_TYPES)[number];

export const SYNC_OPERATIONS = [
  "CREATE",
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

/** Respons pull: envelope daftar rujukan terbarui (paginasi kursor). */
export const syncPullResponseSchema = successListSchema(
  referralSummarySchema,
);
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;
