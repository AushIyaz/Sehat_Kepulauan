import type { Role } from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";

export interface SyncPullScope {
  role: Role;
  facilityId: string | null;
}

export interface SyncPullCursor {
  updatedAt: string;
  id: string;
}

export interface SyncPullRow {
  id: string;
  referral_code: string;
  status: string;
  urgency: string;
  is_emergency_override: boolean;
  weather_code: string;
  from_facility_code: string;
  to_facility_code: string;
  clinical_completeness_pct: number;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  updated_at: Date | string;
  /** Representasi teks penuh (microsecond) untuk kursor yang presisi. */
  cursor_updated_at: string;
  patient_id?: string;
  chief_complaint?: string | null;
  working_diagnosis?: string | null;
  icd10_code?: string | null;
}

/**
 * Pull inkremental berdasarkan `(updated_at, id)`.
 * - PUSKESMAS: hanya rujukan dari faskesnya.
 * - RS: hanya rujukan menuju faskesnya.
 * - DINKES: semua.
 * - TRANSPORT: hanya CONFIRMED dan kolom klinis/PII TIDAK pernah di-SELECT.
 */
export async function listPullRows(
  scope: SyncPullScope,
  cursor: SyncPullCursor | undefined,
  limit: number,
): Promise<SyncPullRow[]> {
  const clinical = scope.role !== "TRANSPORT";
  const columns: (string | ReturnType<typeof db.raw>)[] = [
    "r.id",
    "r.referral_code",
    "r.status",
    "r.urgency",
    "r.is_emergency_override",
    "r.weather_code",
    "ff.code as from_facility_code",
    "tf.code as to_facility_code",
    "r.clinical_completeness_pct",
    "r.decision_at_device",
    "r.received_at_server",
    "r.updated_at",
    // Date JS kehilangan microsecond; kursor memakai teks penuh dari PG.
    db.raw("r.updated_at::text as cursor_updated_at"),
  ];
  if (clinical) {
    columns.push(
      "r.patient_id",
      "r.chief_complaint",
      "r.working_diagnosis",
      "r.icd10_code",
    );
  }

  const query = db("referrals as r")
    .join("facilities as ff", "ff.id", "r.from_facility_id")
    .join("facilities as tf", "tf.id", "r.to_facility_id")
    .select(columns);

  if (scope.role === "PUSKESMAS") {
    query.where("r.from_facility_id", scope.facilityId);
  } else if (scope.role === "RS") {
    query.where("r.to_facility_id", scope.facilityId);
  } else if (scope.role === "TRANSPORT") {
    // Tugas yang sudah dikonfirmasi DAN sedang berjalan tetap bisa diperbarui.
    query.whereIn("r.status", ["CONFIRMED", "IN_TRANSIT"]);
  }

  if (cursor) {
    query.whereRaw(
      "(r.updated_at, r.id) > (?::timestamptz, ?::uuid)",
      [cursor.updatedAt, cursor.id],
    );
  }
  query.orderBy("r.updated_at", "asc").orderBy("r.id", "asc").limit(limit + 1);
  return (await query) as SyncPullRow[];
}

export interface SyncConflictRow {
  id: string;
  entity_type: string;
  entity_id: string | null;
  conflict_type: string;
  resolution_status: string;
  resolution_strategy: string | null;
  resolved_at: Date | string | null;
  client_payload: unknown;
  server_payload: unknown;
  received_at_server: Date | string;
  cursor_received_at?: string;
}

export async function listConflictRows(
  cursor: { receivedAt: string; id: string } | undefined,
  limit: number,
): Promise<SyncConflictRow[]> {
  const query = db("sync_conflicts").select(
    "id",
    "entity_type",
    "entity_id",
    "conflict_type",
    "resolution_status",
    "resolution_strategy",
    "resolved_at",
    "client_payload",
    "server_payload",
    "received_at_server",
    db.raw("received_at_server::text as cursor_received_at"),
  );
  if (cursor) {
    query.whereRaw("(received_at_server, id) < (?::timestamptz, ?::uuid)", [
      cursor.receivedAt,
      cursor.id,
    ]);
  }
  query.orderBy("received_at_server", "desc").orderBy("id", "desc").limit(limit + 1);
  return query;
}

export async function lockConflict(
  trx: import("knex").Knex.Transaction,
  id: string,
): Promise<SyncConflictRow | undefined> {
  const locked = await trx("sync_conflicts").where({ id }).forUpdate().first("id");
  if (!locked) return undefined;
  return trx("sync_conflicts")
    .where({ id })
    .select(
      "id",
      "entity_type",
      "entity_id",
      "conflict_type",
      "resolution_status",
      "resolution_strategy",
      "resolved_at",
      "client_payload",
      "server_payload",
      "received_at_server",
    )
    .first();
}
