import type { Knex } from "knex";
import { db } from "../../db/knex.js";

export type DbTarget = Knex | Knex.Transaction;

export interface ClinicalSummaryRow {
  id: string;
  referral_id: string;
  author_user_id: string | null;
  summary: string;
  icd10_code: string | null;
  structured_json: unknown;
  version: number;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const COLUMNS = [
  "id",
  "referral_id",
  "author_user_id",
  "summary",
  "icd10_code",
  "structured_json",
  "version",
  "decision_at_device",
  "received_at_server",
  "created_at",
  "updated_at",
] as const;

export async function findSummaryByReferral(
  referralId: string,
  target: DbTarget = db,
): Promise<ClinicalSummaryRow | undefined> {
  return target("clinical_summaries")
    .where({ referral_id: referralId })
    .first(...COLUMNS);
}

export async function lockSummaryByReferral(
  trx: Knex.Transaction,
  referralId: string,
): Promise<ClinicalSummaryRow | undefined> {
  return trx("clinical_summaries")
    .where({ referral_id: referralId })
    .forUpdate()
    .first(...COLUMNS);
}

export async function insertSummary(
  row: Record<string, unknown>,
  target: DbTarget = db,
): Promise<ClinicalSummaryRow> {
  const [inserted] = await target("clinical_summaries")
    .insert(row)
    .returning("id");
  return (await target("clinical_summaries")
    .where({ id: (inserted as { id: string }).id })
    .first(...COLUMNS)) as ClinicalSummaryRow;
}

export async function updateSummary(
  id: string,
  patch: Record<string, unknown>,
  target: DbTarget = db,
): Promise<void> {
  await target("clinical_summaries").where({ id }).update({
    ...patch,
    updated_at: new Date(),
  });
}

export async function listSummariesForReferrals(
  referralIds: string[],
): Promise<ClinicalSummaryRow[]> {
  if (referralIds.length === 0) return [];
  return db("clinical_summaries")
    .whereIn("referral_id", referralIds)
    .select(...COLUMNS);
}

export async function icd10Exists(code: string): Promise<boolean> {
  const row = await db("icd10_codes").where({ code }).first("code");
  return Boolean(row);
}
