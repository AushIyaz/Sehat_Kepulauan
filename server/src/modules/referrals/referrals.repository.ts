import type { Knex } from "knex";
import type { Role } from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";

export type DbTarget = Knex | Knex.Transaction;

export interface ReferralRow {
  id: string;
  referral_code: string;
  patient_id: string;
  from_facility_id: string;
  to_facility_id: string;
  from_facility_code: string;
  to_facility_code: string;
  status: string;
  urgency: string;
  weather_code: string;
  age_years: number | null;
  sex: "L" | "P" | null;
  chief_complaint: string | null;
  working_diagnosis: string | null;
  icd10_code: string | null;
  vital_signs: string | null;
  treatments_given: string | null;
  referral_reason: string | null;
  clinical_notes: string | null;
  rejection_reason_code: string | null;
  rejection_alternative: string | null;
  rejection_note: string | null;
  is_emergency_override: boolean;
  missing_fields_pending_json: unknown;
  clinical_completeness_pct: number;
  confirmed_at: Date | string | null;
  arrived_at: Date | string | null;
  served_at: Date | string | null;
  rejected_at: Date | string | null;
  wait_time_minutes: number | null;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  created_by_user_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ReferralHistoryRow {
  id: string;
  referral_id: string;
  from_status: string | null;
  to_status: string;
  actor_role: string | null;
  note: string | null;
  received_at_server: Date | string;
}

export interface ClinicalSummaryRow {
  id: string;
  referral_id: string;
  summary: string;
  icd10_code: string | null;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
}

export interface FacilityRef {
  id: string;
  code: string;
  facility_type: string;
  is_active: boolean;
}

export async function findFacilityByCode(
  code: string,
  target: DbTarget = db,
): Promise<FacilityRef | undefined> {
  return target("facilities")
    .where({ code })
    .first("id", "code", "facility_type", "is_active");
}

function referralSelect(target: DbTarget) {
  return target("referrals as r")
    .join("facilities as ff", "ff.id", "r.from_facility_id")
    .join("facilities as tf", "tf.id", "r.to_facility_id")
    .select(
      "r.id",
      "r.referral_code",
      "r.patient_id",
      "r.from_facility_id",
      "r.to_facility_id",
      "ff.code as from_facility_code",
      "tf.code as to_facility_code",
      "r.status",
      "r.urgency",
      "r.weather_code",
      "r.age_years",
      "r.sex",
      "r.chief_complaint",
      "r.working_diagnosis",
      "r.icd10_code",
      "r.vital_signs",
      "r.treatments_given",
      "r.referral_reason",
      "r.clinical_notes",
      "r.rejection_reason_code",
      "r.rejection_alternative",
      "r.rejection_note",
      "r.is_emergency_override",
      "r.missing_fields_pending_json",
      "r.clinical_completeness_pct",
      "r.confirmed_at",
      "r.arrived_at",
      "r.served_at",
      "r.rejected_at",
      "r.wait_time_minutes",
      "r.decision_at_device",
      "r.received_at_server",
      "r.created_by_user_id",
      "r.created_at",
      "r.updated_at",
    );
}

export async function findReferralById(
  id: string,
  target: DbTarget = db,
): Promise<ReferralRow | undefined> {
  return (await referralSelect(target).where("r.id", id).first()) as
    | ReferralRow
    | undefined;
}

export async function lockReferral(
  trx: Knex.Transaction,
  id: string,
): Promise<ReferralRow | undefined> {
  const locked = await trx("referrals").where({ id }).forUpdate().first("id");
  if (!locked) return undefined;
  return findReferralById(id, trx);
}

export async function insertReferral(
  row: Record<string, unknown>,
  target: DbTarget = db,
): Promise<ReferralRow> {
  const [inserted] = await target("referrals").insert(row).returning("id");
  return (await findReferralById((inserted as { id: string }).id, target)) as ReferralRow;
}

export async function updateReferral(
  id: string,
  patch: Record<string, unknown>,
  target: DbTarget = db,
): Promise<void> {
  await target("referrals").where({ id }).update({ ...patch, updated_at: new Date() });
}

export interface ReferralScope {
  role: Role;
  facilityId: string | null;
}

export interface ReferralCursor {
  priority: number;
  decisionAt: string;
  id: string;
}

export interface ReferralListFilter {
  status?: string | undefined;
  urgency?: string | undefined;
  cursor?: ReferralCursor | undefined;
  limit: number;
}

const PRIORITY_SQL = `CASE
  WHEN r.is_emergency_override OR r.urgency = 'GAWAT_DARURAT' THEN 0
  WHEN r.urgency = 'MENDESAK' THEN 1
  ELSE 2
END`;

function applyScope(
  query: Knex.QueryBuilder,
  scope: ReferralScope,
): Knex.QueryBuilder {
  if (scope.role === "PUSKESMAS") query.where("r.from_facility_id", scope.facilityId);
  else if (scope.role === "RS") query.where("r.to_facility_id", scope.facilityId);
  return query;
}

/**
 * Urutan antrean: darurat (override/GAWAT_DARURAT) paling atas, lalu
 * MENDESAK/RUTIN, lalu decision_at_device paling lama menunggu.
 */
export async function listReferralRows(
  scope: ReferralScope,
  filter: ReferralListFilter,
): Promise<ReferralRow[]> {
  const query = applyScope(referralSelect(db), scope);
  if (filter.status) query.where("r.status", filter.status);
  if (filter.urgency) query.where("r.urgency", filter.urgency);
  if (filter.cursor) {
    query.whereRaw(
      `(${PRIORITY_SQL}, r.decision_at_device, r.id) > (?::int, ?::timestamptz, ?::uuid)`,
      [filter.cursor.priority, filter.cursor.decisionAt, filter.cursor.id],
    );
  }
  query
    .orderByRaw(`${PRIORITY_SQL} ASC`)
    .orderBy("r.decision_at_device", "asc")
    .orderBy("r.id", "asc")
    .limit(filter.limit + 1);
  return (await query) as ReferralRow[];
}

export function priorityOf(row: Pick<ReferralRow, "is_emergency_override" | "urgency">): number {
  if (row.is_emergency_override || row.urgency === "GAWAT_DARURAT") return 0;
  if (row.urgency === "MENDESAK") return 1;
  return 2;
}

export async function insertStatusHistory(
  entry: {
    referralId: string;
    fromStatus: string | null;
    toStatus: string;
    actorUserId: string;
    actorRole: string;
    note?: string | null;
    decisionAtDevice?: Date | null;
  },
  target: DbTarget = db,
): Promise<void> {
  await target("referral_status_history").insert({
    referral_id: entry.referralId,
    from_status: entry.fromStatus,
    to_status: entry.toStatus,
    actor_user_id: entry.actorUserId,
    actor_role: entry.actorRole,
    note: entry.note ?? null,
    decision_at_device: entry.decisionAtDevice ?? null,
  });
}

export async function listStatusHistory(
  referralId: string,
  target: DbTarget = db,
): Promise<ReferralHistoryRow[]> {
  return target("referral_status_history")
    .where({ referral_id: referralId })
    .orderBy("received_at_server", "asc")
    .select(
      "id",
      "referral_id",
      "from_status",
      "to_status",
      "actor_role",
      "note",
      "received_at_server",
    );
}

export async function listHistoryForReferrals(
  referralIds: string[],
): Promise<ReferralHistoryRow[]> {
  if (referralIds.length === 0) return [];
  return db("referral_status_history")
    .whereIn("referral_id", referralIds)
    .orderBy("received_at_server", "asc");
}

export async function listClinicalSummaries(
  referralId: string,
): Promise<ClinicalSummaryRow[]> {
  return db("clinical_summaries")
    .where({ referral_id: referralId })
    .orderBy("received_at_server", "asc");
}

export interface OperationsCursor {
  updatedAt: string;
  id: string;
}

export async function listOperationsRows(
  facilityId: string,
  cursor: OperationsCursor | undefined,
  limit: number,
): Promise<ReferralRow[]> {
  const query = referralSelect(db).where("r.to_facility_id", facilityId);
  if (cursor) {
    query.whereRaw("(r.updated_at, r.id) < (?::timestamptz, ?::uuid)", [
      cursor.updatedAt,
      cursor.id,
    ]);
  }
  query.orderBy("r.updated_at", "desc").orderBy("r.id", "desc").limit(limit + 1);
  return (await query) as ReferralRow[];
}

export async function countReferralsByStatus(
  facilityId: string,
  since: Date,
): Promise<{ status: string; count: string }[]> {
  return db("referrals")
    .where({ from_facility_id: facilityId })
    .andWhere("received_at_server", ">=", since)
    .groupBy("status")
    .select("status")
    .count({ count: "*" });
}

export async function countPerluDilengkapi(facilityId: string): Promise<number> {
  const row = await db("referrals")
    .where({ from_facility_id: facilityId })
    .whereNotIn("status", ["SERVED", "CANCELLED", "REJECTED"])
    .andWhereRaw("jsonb_array_length(missing_fields_pending_json) > 0")
    .count({ count: "*" })
    .first();
  return Number(row?.count ?? 0);
}
