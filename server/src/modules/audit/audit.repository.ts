import type { Knex } from "knex";
import type { AuditAction, Role } from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";

/** Target query: instance db utama atau transaksi pemanggil. */
export type DbTarget = Knex | Knex.Transaction;

export interface AuditInsert {
  actorUserId?: string | null;
  actorRole?: Role | string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

const SENSITIVE_KEY =
  /(password|passwd|pwd|token|secret|otp|authorization|cookie|recovery.?code|totp)/i;

/**
 * Buang field sensitif dari metadata audit secara rekursif.
 * Password/JWT/refresh token/TOTP secret/recovery code/PII mentah
 * tidak boleh pernah masuk `audit_logs` (guardrail F8).
 */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!metadata) return null;
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);
    if (value !== null && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (SENSITIVE_KEY.test(k)) continue;
        out[k] = clean(v);
      }
      return out;
    }
    if (typeof value === "string" && value.length > 500) {
      return value.slice(0, 500);
    }
    return value;
  };
  return clean(metadata) as Record<string, unknown>;
}

export async function insertAudit(
  event: AuditInsert,
  target: DbTarget = db,
): Promise<void> {
  await target("audit_logs").insert({
    actor_user_id: event.actorUserId ?? null,
    actor_role: event.actorRole ?? null,
    action: event.action,
    entity_type: event.entityType,
    entity_id: event.entityId ?? null,
    metadata: sanitizeAuditMetadata(event.metadata ?? null),
  });
}

export interface AuditListFilter {
  actorUserId?: string | undefined;
  action?: AuditAction | undefined;
  from?: string | undefined;
  to?: string | undefined;
  cursor?: { receivedAt: string; id: string } | undefined;
  limit: number;
}

export interface AuditRow {
  id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: AuditAction;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  received_at_server: Date | string;
}

export async function listAuditRows(
  filter: AuditListFilter,
  target: DbTarget = db,
): Promise<AuditRow[]> {
  const query = target("audit_logs").select(
    "id",
    "actor_user_id",
    "actor_role",
    "action",
    "entity_type",
    "entity_id",
    "metadata",
    "received_at_server",
  );
  if (filter.actorUserId) query.where("actor_user_id", filter.actorUserId);
  if (filter.action) query.where("action", filter.action);
  if (filter.from) query.where("received_at_server", ">=", filter.from);
  if (filter.to) query.where("received_at_server", "<=", filter.to);
  if (filter.cursor) {
    query.whereRaw("(received_at_server, id) < (?, ?)", [
      filter.cursor.receivedAt,
      filter.cursor.id,
    ]);
  }
  query.orderBy("received_at_server", "desc").orderBy("id", "desc");
  query.limit(filter.limit + 1);
  return (await query) as AuditRow[];
}
