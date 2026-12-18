import { z } from "zod";
import { AUDIT_ACTIONS, ROLES } from "../enums.js";
import { cursorPageQuerySchema } from "./common.schema.js";

/**
 * Kontrak read-only audit log (US-DNK-05, F8). Tidak ada schema
 * tulis/update/delete untuk audit: `audit_logs` append-only di DB.
 */
export const auditLogSummarySchema = z.object({
  id: z.string().uuid(),
  actor_user_id: z.string().uuid().nullable(),
  actor_role: z.enum(ROLES).nullable(),
  action: z.enum(AUDIT_ACTIONS),
  entity_type: z.string(),
  entity_id: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  received_at_server: z.string().datetime({ offset: true }),
});
export type AuditLogSummary = z.infer<typeof auditLogSummarySchema>;

/** Filter daftar audit: aktor, aksi, dan rentang waktu penerimaan server. */
export const auditLogQuerySchema = cursorPageQuerySchema.extend({
  actor_user_id: z.string().uuid().optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
