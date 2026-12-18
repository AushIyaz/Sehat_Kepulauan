import type { AuditLogQuery, AuditLogSummary } from "@sehatkepulauan/shared";
import {
  insertAudit,
  listAuditRows,
  type AuditInsert,
  type DbTarget,
} from "./audit.repository.js";
import { db } from "../../db/knex.js";

/**
 * Helper audit terpusat F8. Semua event keamanan (login, MFA, reuse
 * refresh token, penolakan RBAC, wipe, logout) dicatat lewat sini
 * supaya sanitasi metadata konsisten dan tidak ada secret yang lolos.
 */
export async function writeAudit(
  event: AuditInsert,
  target?: DbTarget,
): Promise<void> {
  await insertAudit(event, target ?? db);
}

function encodeCursor(row: { received_at_server: Date | string; id: string }): string {
  const receivedAt =
    row.received_at_server instanceof Date
      ? row.received_at_server.toISOString()
      : new Date(row.received_at_server).toISOString();
  return Buffer.from(JSON.stringify({ receivedAt, id: row.id }), "utf8").toString(
    "base64url",
  );
}

function decodeCursor(
  cursor: string | undefined,
): { receivedAt: string; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { receivedAt?: unknown; id?: unknown };
    if (typeof parsed.receivedAt === "string" && typeof parsed.id === "string") {
      return { receivedAt: parsed.receivedAt, id: parsed.id };
    }
  } catch {
    // Kursor rusak diperlakukan sebagai halaman pertama; klien PWA
    // selalu meneruskan kursor dari respons server apa adanya.
  }
  return undefined;
}

export async function listAuditLogs(query: AuditLogQuery): Promise<{
  data: AuditLogSummary[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  const rows = await listAuditRows({
    actorUserId: query.actor_user_id,
    action: query.action,
    from: query.from,
    to: query.to,
    cursor: decodeCursor(query.cursor),
    limit: query.limit,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const data: AuditLogSummary[] = page.map((row) => ({
    id: row.id,
    actor_user_id: row.actor_user_id,
    actor_role: (row.actor_role as AuditLogSummary["actor_role"]) ?? null,
    action: row.action,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    metadata: row.metadata ?? null,
    received_at_server:
      row.received_at_server instanceof Date
        ? row.received_at_server.toISOString()
        : new Date(row.received_at_server).toISOString(),
  }));
  const last = page[page.length - 1];
  return {
    data,
    pagination: {
      nextCursor: hasMore && last ? encodeCursor(last) : null,
      hasMore,
      limit: query.limit,
    },
  };
}
