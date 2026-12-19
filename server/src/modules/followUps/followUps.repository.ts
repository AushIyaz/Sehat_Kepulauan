import type { Knex } from "knex";
import { db } from "../../db/knex.js";

export type DbTarget = Knex | Knex.Transaction;

export interface FollowUpRow {
  id: string;
  referral_id: string;
  referral_code: string | null;
  facility_id: string;
  facility_code: string | null;
  status: string;
  due_at: Date | string;
  cursor_due_at: string;
  scheduled_date: Date | string | null;
  control_date: Date | string | null;
  instructions: string | null;
  medication_plan: string | null;
  notes: string | null;
  source: string;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  completed_at: Date | string | null;
  completed_decision_at_device: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function baseSelect(target: DbTarget) {
  return target("follow_ups as f")
    .leftJoin("referrals as r", "r.id", "f.referral_id")
    .leftJoin("facilities as fac", "fac.id", "f.facility_id")
    .select(
      "f.id",
      "f.referral_id",
      "r.referral_code as referral_code",
      "f.facility_id",
      "fac.code as facility_code",
      "f.status",
      "f.due_at",
      target.raw("f.due_at::text as cursor_due_at"),
      "f.scheduled_date",
      "f.control_date",
      "f.instructions",
      "f.medication_plan",
      "f.notes",
      "f.source",
      "f.decision_at_device",
      "f.received_at_server",
      "f.completed_at",
      "f.completed_decision_at_device",
      "f.created_at",
      "f.updated_at",
    );
}

export async function findFollowUpById(
  id: string,
  target: DbTarget = db,
): Promise<FollowUpRow | undefined> {
  return baseSelect(target).where("f.id", id).first();
}

export async function lockFollowUp(
  trx: Knex.Transaction,
  id: string,
): Promise<FollowUpRow | undefined> {
  const locked = await trx("follow_ups").where({ id }).forUpdate().first("id");
  if (!locked) return undefined;
  return findFollowUpById(id, trx);
}

export async function insertFollowUp(
  row: Record<string, unknown>,
  target: DbTarget = db,
): Promise<FollowUpRow> {
  const [inserted] = await target("follow_ups").insert(row).returning("id");
  return (await findFollowUpById((inserted as { id: string }).id, target)) as FollowUpRow;
}

export async function updateFollowUp(
  id: string,
  patch: Record<string, unknown>,
  target: DbTarget = db,
): Promise<void> {
  await target("follow_ups").where({ id }).update({ ...patch, updated_at: new Date() });
}

export interface FollowUpCursor {
  dueAt: string;
  id: string;
}

export interface FollowUpFilter {
  facilityId: string;
  status?: string | undefined;
  due?: "upcoming" | "overdue" | undefined;
  cursor?: FollowUpCursor | undefined;
  limit: number;
}

export async function listFollowUpRows(filter: FollowUpFilter): Promise<FollowUpRow[]> {
  const query = baseSelect(db).where("f.facility_id", filter.facilityId);
  if (filter.status) query.where("f.status", filter.status);
  if (filter.due === "upcoming") {
    query.where("f.status", "DIPESAN").andWhere("f.due_at", ">=", new Date());
  } else if (filter.due === "overdue") {
    query.where("f.status", "DIPESAN").andWhere("f.due_at", "<", new Date());
  }
  if (filter.cursor) {
    query.whereRaw("(f.due_at, f.id) > (?::timestamptz, ?::uuid)", [
      filter.cursor.dueAt,
      filter.cursor.id,
    ]);
  }
  query.orderBy("f.due_at", "asc").orderBy("f.id", "asc").limit(filter.limit + 1);
  return (await query) as FollowUpRow[];
}

export async function summaryCounts(
  facilityId: string,
  now: Date,
): Promise<{ aktif: number; jatuh_tempo: number; selesai: number }> {
  const row = await db("follow_ups")
    .where({ facility_id: facilityId })
    .select(
      db.raw(
        "count(*) filter (where status = 'DIPESAN' and due_at >= ?)::int as aktif",
        [now],
      ),
      db.raw(
        "count(*) filter (where status = 'DIPESAN' and due_at < ?)::int as jatuh_tempo",
        [now],
      ),
      db.raw(
        "count(*) filter (where status in ('DILAKSANAKAN','TIDAK_DILAKSANAKAN'))::int as selesai",
      ),
    )
    .first();
  return {
    aktif: Number(row?.aktif ?? 0),
    jatuh_tempo: Number(row?.jatuh_tempo ?? 0),
    selesai: Number(row?.selesai ?? 0),
  };
}

export async function listFollowUpsForReferral(
  referralId: string,
): Promise<FollowUpRow[]> {
  return (await baseSelect(db)
    .where("f.referral_id", referralId)
    .orderBy("f.due_at", "asc")) as FollowUpRow[];
}

export async function listFollowUpsForReferrals(
  referralIds: string[],
): Promise<FollowUpRow[]> {
  if (referralIds.length === 0) return [];
  return (await baseSelect(db)
    .whereIn("f.referral_id", referralIds)
    .orderBy("f.due_at", "asc")) as FollowUpRow[];
}
