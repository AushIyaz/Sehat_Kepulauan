import type { Knex } from "knex";
import type {
  TransportAssignmentSummary,
  TransportHistoryItem,
  TransportUpdateSummary,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";

/**
 * Repo transport (F12). Semua proyeksi EKSPLISIT dan operasional:
 * tidak ada kolom klinis/PII pasien yang pernah di-SELECT.
 */

export interface TransportUpdateRow {
  id: string;
  referral_id: string;
  referral_code: string | null;
  vehicle_code: string | null;
  status: string;
  weather_code: string;
  delay_category: string;
  operational_delay_minutes: number;
  latitude: string | number | null;
  longitude: string | number | null;
  note: string | null;
  eta_at: Date | string | null;
  scheduled_at: Date | string | null;
  departed_at: Date | string | null;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  cursor_received_at: string | null;
}

const UPDATE_COLUMNS = [
  "tu.id",
  "tu.referral_id",
  "r.referral_code as referral_code",
  "tu.vehicle_code",
  "tu.status",
  "tu.weather_code",
  "tu.delay_category",
  "tu.operational_delay_minutes",
  "tu.latitude",
  "tu.longitude",
  "tu.note",
  "tu.eta_at",
  "tu.scheduled_at",
  "tu.departed_at",
  "tu.decision_at_device",
  "tu.received_at_server",
] as const;

function updateSelect(target: Knex | Knex.Transaction) {
  return target("transport_updates as tu")
    .leftJoin("referrals as r", "r.id", "tu.referral_id")
    .select(
      ...UPDATE_COLUMNS,
      target.raw("tu.received_at_server::text as cursor_received_at"),
    );
}

/**
 * Penugasan untuk peran TRANSPORT (guardrail US-TRP-01/F8): SELECT hanya
 * kolom operasional. Status yang boleh tampil: CONFIRMED & IN_TRANSIT.
 */
export async function listTransportAssignmentRows(options: {
  cursor?: { createdAt: string; id: string } | undefined;
  limit: number;
}): Promise<(TransportAssignmentSummary & { created_at: Date | string })[]> {
  const query = db("referrals as r")
    .select(
      "r.id as id",
      "r.id as referral_id",
      "r.referral_code as referral_code",
      "r.status as status",
      "ff.code as from_facility_code",
      "tf.code as to_facility_code",
      "r.weather_code as weather_code",
      db.raw("NULL as scheduled_at"),
      "r.created_at as created_at",
    )
    .join("facilities as ff", "ff.id", "r.from_facility_id")
    .join("facilities as tf", "tf.id", "r.to_facility_id")
    .whereIn("r.status", ["CONFIRMED", "IN_TRANSIT"]);
  if (options.cursor) {
    query.whereRaw("(r.created_at, r.id) < (?::timestamptz, ?::uuid)", [
      options.cursor.createdAt,
      options.cursor.id,
    ]);
  }
  query.orderBy("r.created_at", "desc").orderBy("r.id", "desc");
  query.limit(options.limit + 1);
  return (await query) as never;
}

export async function findTransportUpdateByClientMutation(
  clientMutationId: string,
  target: Knex | Knex.Transaction = db,
): Promise<TransportUpdateRow | undefined> {
  return updateSelect(target)
    .where("tu.client_mutation_id", clientMutationId)
    .first();
}

export async function insertTransportUpdate(
  row: Record<string, unknown>,
  target: Knex | Knex.Transaction = db,
): Promise<TransportUpdateRow> {
  const [inserted] = await target("transport_updates")
    .insert(row)
    .returning("id");
  return (await updateSelect(target)
    .where("tu.id", (inserted as { id: string }).id)
    .first()) as TransportUpdateRow;
}

/** Riwayat perjalanan selesai/dibatalkan (operasional, tanpa data klinis). */
export async function listTransportHistoryRows(options: {
  cursor?: { receivedAt: string; id: string } | undefined;
  limit: number;
}): Promise<(TransportHistoryItem & { id: string; cursor_received_at: string })[]> {
  const query = db("transport_updates as tu")
    .join("referrals as r", "r.id", "tu.referral_id")
    .select(
      "tu.id",
      "tu.referral_id",
      "r.referral_code",
      "r.status as referral_status",
      "tu.status as transport_status",
      "tu.weather_code",
      "tu.delay_category",
      "tu.operational_delay_minutes",
      "tu.departed_at",
      "tu.eta_at",
      "tu.received_at_server",
      "tu.updated_at",
      db.raw("tu.received_at_server::text as cursor_received_at"),
    )
    .where((builder) => {
      builder
        .whereIn("r.status", ["ARRIVED", "SERVED", "CANCELLED"])
        .orWhereIn("tu.status", ["TIBA_DI_RS", "SELESAI", "DIBATALKAN"]);
    });
  if (options.cursor) {
    query.whereRaw("(tu.received_at_server, tu.id) < (?::timestamptz, ?::uuid)", [
      options.cursor.receivedAt,
      options.cursor.id,
    ]);
  }
  query
    .orderBy("tu.received_at_server", "desc")
    .orderBy("tu.id", "desc")
    .limit(options.limit + 1);
  return (await query) as never;
}

/** Pembaruan terbaru per rujukan untuk pull TRANSPORT (non-klinis). */
export async function latestTransportUpdatesForReferrals(
  referralIds: string[],
): Promise<TransportUpdateRow[]> {
  if (referralIds.length === 0) return [];
  return updateSelect(db)
    .whereIn("tu.referral_id", referralIds)
    .orderBy("tu.received_at_server", "desc")
    .orderBy("tu.id", "desc");
}
