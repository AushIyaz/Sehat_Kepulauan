import type { Knex } from "knex";

/**
 * Migrasi Iterasi 2 Slice 1 (F5 ringkasan klinis, F6 rujuk balik/tindak
 * lanjut 14 hari).
 *
 * Idempoten, hanya MENAMBAH kolom/index pada `clinical_summaries` &
 * `follow_ups`, plus perluasan constraint `audit_logs`. Tidak menyentuh
 * migrasi Gate 0/F8/Slice 2/Slice 3 maupun F10/`migration_batches`
 * (BR-08 tetap terkunci).
 */

const AUDIT_ACTIONS_BEFORE = [
  "LOGIN_SUCCESS", "LOGIN_FAILED", "MFA_VERIFIED", "MFA_FAILED",
  "LOGOUT", "DEVICE_REVOKED", "PATIENT_CREATED", "PATIENT_VIEWED",
  "PATIENT_MERGED", "REFERRAL_CREATED", "REFERRAL_STATUS_CHANGED",
  "REFERRAL_REJECTED", "REFERRAL_SUPPLEMENTED", "SYNC_PUSH", "SYNC_PULL",
  "MIGRATION_BLOCKED_PRE_DPIA", "DATA_EXPORTED", "MFA_ENROLLMENT_STARTED",
  "MFA_ENROLLED", "REFRESH_TOKEN_REUSE", "RBAC_FORBIDDEN", "WIPE_REQUESTED",
  "WIPE_ACKED",
] as const;

const AUDIT_ACTIONS_ITER2 = [
  ...AUDIT_ACTIONS_BEFORE,
  "CLINICAL_SUMMARY_CREATED",
  "CLINICAL_SUMMARY_UPDATED",
  "FOLLOW_UP_CREATED",
  "FOLLOW_UP_COMPLETED",
] as const;

function auditCheckSql(actions: readonly string[]): string {
  return `action IN (${actions.map((a) => `'${a}'`).join(",")})`;
}

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE clinical_summaries
      ADD COLUMN IF NOT EXISTS structured_json jsonb,
      ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS confirmed_at timestamptz
  `);

  await knex.raw(`
    ALTER TABLE follow_ups
      ADD COLUMN IF NOT EXISTS due_at timestamptz,
      ADD COLUMN IF NOT EXISTS facility_id uuid REFERENCES facilities(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS instructions text,
      ADD COLUMN IF NOT EXISTS medication_plan text,
      ADD COLUMN IF NOT EXISTS control_date date,
      ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS completed_at timestamptz,
      ADD COLUMN IF NOT EXISTS completed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS completed_decision_at_device timestamptz,
      ADD COLUMN IF NOT EXISTS source varchar(24) NOT NULL DEFAULT 'SERVED'
  `);

  // Backfill data lama: due_at = received_at_server + 14 hari (fallback
  // created_at), facility = Puskesmas asal rujukan.
  await knex.raw(`
    UPDATE follow_ups f
    SET due_at = COALESCE(
          f.due_at,
          f.received_at_server + interval '14 days',
          f.created_at + interval '14 days'
        ),
        facility_id = COALESCE(
          f.facility_id,
          (SELECT r.from_facility_id FROM referrals r WHERE r.id = f.referral_id)
        )
  `);
  await knex.raw("ALTER TABLE follow_ups ALTER COLUMN due_at SET NOT NULL");

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'follow_ups_source_check'
      ) THEN
        ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_source_check
        CHECK (source IN ('SERVED','BACK_REFERRAL'));
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'follow_ups_due_at_check'
      ) THEN
        ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_due_at_check
        CHECK (due_at IS NOT NULL);
      END IF;
    END $$;
  `);

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS follow_ups_facility_status_due_idx
    ON follow_ups (facility_id, status, due_at)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS follow_ups_referral_idx
    ON follow_ups (referral_id, due_at)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS clinical_summaries_updated_idx
    ON clinical_summaries (updated_at)
  `);

  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_ITER2)})
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_BEFORE)})
  `);
  await knex.raw("DROP INDEX IF EXISTS clinical_summaries_updated_idx");
  await knex.raw("DROP INDEX IF EXISTS follow_ups_referral_idx");
  await knex.raw("DROP INDEX IF EXISTS follow_ups_facility_status_due_idx");
  await knex.raw(`
    ALTER TABLE follow_ups
      DROP CONSTRAINT IF EXISTS follow_ups_due_at_check,
      DROP CONSTRAINT IF EXISTS follow_ups_source_check,
      DROP COLUMN IF EXISTS source,
      DROP COLUMN IF EXISTS completed_decision_at_device,
      DROP COLUMN IF EXISTS completed_by_user_id,
      DROP COLUMN IF EXISTS completed_at,
      DROP COLUMN IF EXISTS created_by_user_id,
      DROP COLUMN IF EXISTS control_date,
      DROP COLUMN IF EXISTS medication_plan,
      DROP COLUMN IF EXISTS instructions,
      DROP COLUMN IF EXISTS facility_id,
      DROP COLUMN IF EXISTS due_at
  `);
  await knex.raw(`
    ALTER TABLE clinical_summaries
      DROP COLUMN IF EXISTS confirmed_at,
      DROP COLUMN IF EXISTS updated_by_user_id,
      DROP COLUMN IF EXISTS version,
      DROP COLUMN IF EXISTS structured_json
  `);
}
