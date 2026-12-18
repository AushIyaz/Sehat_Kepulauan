import type { Knex } from "knex";

/**
 * Migrasi Slice 2 (F1/F2/F3/F4) + master cache.
 *
 * Idempoten (IF NOT EXISTS / DO block) dan TIDAK menyentuh migrasi Gate 0,
 * F8, maupun F10/`migration_batches` (BR-08 tetap terkunci).
 *
 * Isi:
 * - patients: identitas PII terenkripsi (NIK/kontak), hash NIK untuk dedup,
 *   tanggal lahir, penanda ID sementara, asal faskes, dan tautan merge.
 * - referrals: mode darurat F4, daftar field menyusul, persentase
 *   kelengkapan, cap waktu transisi, dan waktu tunggu.
 * - referral_status_history: jejak transisi untuk OperationsScreen RS.
 * - audit_logs: perluasan aksi `PATIENT_VIEWED` (constraint diganti utuh,
 *   trigger append-only tidak diubah).
 */

const AUDIT_ACTIONS_F8 = [
  "LOGIN_SUCCESS", "LOGIN_FAILED", "MFA_VERIFIED", "MFA_FAILED",
  "LOGOUT", "DEVICE_REVOKED", "PATIENT_CREATED", "PATIENT_MERGED",
  "REFERRAL_CREATED", "REFERRAL_STATUS_CHANGED", "REFERRAL_REJECTED",
  "REFERRAL_SUPPLEMENTED", "SYNC_PUSH", "SYNC_PULL",
  "MIGRATION_BLOCKED_PRE_DPIA", "DATA_EXPORTED",
  "MFA_ENROLLMENT_STARTED", "MFA_ENROLLED", "REFRESH_TOKEN_REUSE",
  "RBAC_FORBIDDEN", "WIPE_REQUESTED", "WIPE_ACKED",
] as const;

const AUDIT_ACTIONS_SLICE2 = [
  ...AUDIT_ACTIONS_F8,
  "PATIENT_VIEWED",
] as const;

function auditCheckSql(actions: readonly string[]): string {
  return `action IN (${actions.map((a) => `'${a}'`).join(",")})`;
}

export async function up(knex: Knex): Promise<void> {
  // --- patients: identitas, PII terenkripsi, dedup, merge ---
  await knex.raw(`
    ALTER TABLE patients
      ADD COLUMN IF NOT EXISTS nik_hash varchar(64),
      ADD COLUMN IF NOT EXISTS nik_encrypted text,
      ADD COLUMN IF NOT EXISTS contact_encrypted text,
      ADD COLUMN IF NOT EXISTS birth_date date,
      ADD COLUMN IF NOT EXISTS is_temp_id boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS origin_facility_id uuid REFERENCES facilities(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS merged_into_id uuid REFERENCES patients(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS merged_at timestamptz
  `);
  // NIK unik hanya untuk pasien aktif (belum digabung).
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS patients_nik_hash_unique
    ON patients (nik_hash)
    WHERE nik_hash IS NOT NULL AND merged_into_id IS NULL
  `);
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS patients_origin_facility_idx ON patients (origin_facility_id)",
  );
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS patients_name_lower_idx ON patients (lower(display_name))",
  );
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS patients_dedup_block_idx ON patients (birth_date, village_id)",
  );
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'patients_merge_self_check'
      ) THEN
        ALTER TABLE patients ADD CONSTRAINT patients_merge_self_check
        CHECK (merged_into_id IS NULL OR merged_into_id <> id);
      END IF;
    END $$;
  `);

  // --- referrals: F4 darurat, kelengkapan, cap waktu, waktu tunggu ---
  await knex.raw(`
    ALTER TABLE referrals
      ADD COLUMN IF NOT EXISTS is_emergency_override boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS missing_fields_pending_json jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS clinical_completeness_pct integer NOT NULL DEFAULT 100,
      ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
      ADD COLUMN IF NOT EXISTS arrived_at timestamptz,
      ADD COLUMN IF NOT EXISTS served_at timestamptz,
      ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
      ADD COLUMN IF NOT EXISTS wait_time_minutes integer,
      ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL
  `);
  // Data lama: rujukan GAWAT_DARURAT dianggap mode darurat agar konsisten.
  await knex.raw(`
    UPDATE referrals
    SET is_emergency_override = true
    WHERE urgency = 'GAWAT_DARURAT' AND is_emergency_override = false
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'referrals_completeness_check'
      ) THEN
        ALTER TABLE referrals ADD CONSTRAINT referrals_completeness_check
        CHECK (clinical_completeness_pct BETWEEN 0 AND 100);
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'referrals_wait_time_check'
      ) THEN
        ALTER TABLE referrals ADD CONSTRAINT referrals_wait_time_check
        CHECK (wait_time_minutes IS NULL OR wait_time_minutes >= 0);
      END IF;
    END $$;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS referrals_to_facility_priority_idx
    ON referrals (to_facility_id, status, urgency, decision_at_device)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS referrals_from_facility_priority_idx
    ON referrals (from_facility_id, status, urgency, decision_at_device)
  `);

  // --- riwayat status (append per transisi) ---
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS referral_status_history (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_id uuid NOT NULL REFERENCES referrals(id) ON DELETE CASCADE,
      from_status varchar(32),
      to_status varchar(32) NOT NULL,
      actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      actor_role varchar(24),
      note text,
      decision_at_device timestamptz,
      received_at_server timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS referral_status_history_referral_idx
    ON referral_status_history (referral_id, received_at_server)
  `);

  // --- audit_logs: perluasan aksi (append-only trigger tetap) ---
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_SLICE2)})
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_F8)})
  `);
  await knex.raw("DROP TABLE IF EXISTS referral_status_history");
  await knex.raw("DROP INDEX IF EXISTS referrals_from_facility_priority_idx");
  await knex.raw("DROP INDEX IF EXISTS referrals_to_facility_priority_idx");
  await knex.raw(`
    ALTER TABLE referrals
      DROP CONSTRAINT IF EXISTS referrals_wait_time_check,
      DROP CONSTRAINT IF EXISTS referrals_completeness_check,
      DROP COLUMN IF EXISTS created_by_user_id,
      DROP COLUMN IF EXISTS wait_time_minutes,
      DROP COLUMN IF EXISTS rejected_at,
      DROP COLUMN IF EXISTS served_at,
      DROP COLUMN IF EXISTS arrived_at,
      DROP COLUMN IF EXISTS confirmed_at,
      DROP COLUMN IF EXISTS clinical_completeness_pct,
      DROP COLUMN IF EXISTS missing_fields_pending_json,
      DROP COLUMN IF EXISTS is_emergency_override
  `);
  await knex.raw("DROP INDEX IF EXISTS patients_dedup_block_idx");
  await knex.raw("DROP INDEX IF EXISTS patients_name_lower_idx");
  await knex.raw("DROP INDEX IF EXISTS patients_origin_facility_idx");
  await knex.raw("DROP INDEX IF EXISTS patients_nik_hash_unique");
  await knex.raw(`
    ALTER TABLE patients
      DROP CONSTRAINT IF EXISTS patients_merge_self_check,
      DROP COLUMN IF EXISTS merged_at,
      DROP COLUMN IF EXISTS merged_into_id,
      DROP COLUMN IF EXISTS created_by_user_id,
      DROP COLUMN IF EXISTS origin_facility_id,
      DROP COLUMN IF EXISTS is_temp_id,
      DROP COLUMN IF EXISTS birth_date,
      DROP COLUMN IF EXISTS contact_encrypted,
      DROP COLUMN IF EXISTS nik_encrypted,
      DROP COLUMN IF EXISTS nik_hash
  `);
}
