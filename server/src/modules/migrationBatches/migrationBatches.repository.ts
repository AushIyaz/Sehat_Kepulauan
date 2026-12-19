import { db } from "../../db/knex.js";

export interface MigrationBatchRow {
  id: string;
  batch_code: string;
  period: string | null;
  facility_id: string | null;
  dpia_approved: boolean;
  status: string;
  submitted_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export async function listMigrationBatchRows(limit = 50): Promise<MigrationBatchRow[]> {
  return db("migration_batches")
    .select(
      "id",
      "batch_code",
      "period",
      "facility_id",
      "dpia_approved",
      "status",
      "submitted_at",
      "created_at",
      "updated_at",
    )
    .orderBy("created_at", "desc")
    .limit(limit);
}

/** Simpan metadata dry-run (tanpa PII) ke batch + sampel audit. */
export async function insertDryRunMetadata(input: {
  batchCode: string;
  period: string;
  summary: Record<string, unknown>;
}): Promise<{ id: string; batchCode: string }> {
  return db.transaction(async (trx) => {
    const [batch] = await trx("migration_batches")
      .insert({
        batch_code: input.batchCode,
        period: input.period,
        status: "DRY_RUN",
        submitted_at: new Date(),
      })
      .returning(["id", "batch_code"]);
    await trx("migration_audit_samples").insert({
      migration_batch_id: (batch as { id: string }).id,
      referral_id: null,
      audit_result: "DRY_RUN_SUMMARY",
      notes: JSON.stringify(input.summary),
    });
    return {
      id: (batch as { id: string }).id,
      batchCode: (batch as { batch_code: string }).batch_code,
    };
  });
}

export async function facilityCodes(): Promise<Set<string>> {
  const rows = await db("facilities").select("code");
  return new Set(rows.map((row: { code: string }) => row.code));
}

export async function icd10Codes(): Promise<Set<string>> {
  const rows = await db("icd10_codes").select("code");
  return new Set(rows.map((row: { code: string }) => row.code));
}
