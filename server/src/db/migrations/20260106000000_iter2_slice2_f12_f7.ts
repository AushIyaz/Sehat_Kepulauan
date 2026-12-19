import type { Knex } from "knex";

/**
 * Migrasi Iterasi 2 Slice 2 (F12 transport laut + F7 lanjutan).
 *
 * Idempoten dan hanya MENAMBAH kolom/index/constraint:
 * - transport_updates: cuaca, ETA/jadwal/keberangkatan, klasifikasi delay,
 *   pembuat update.
 * - sync_conflicts: jejak resolusi manual DINKES.
 * - audit_logs: aksi pembaruan transport & resolusi konflik.
 *
 * Tidak menyentuh migrasi Gate 0/F8/Slice 1-3/F5-F6, tidak menyentuh
 * F10/`migration_batches` (BR-08 tetap terkunci).
 */

const AUDIT_ACTIONS_BEFORE = [
  "LOGIN_SUCCESS", "LOGIN_FAILED", "MFA_VERIFIED", "MFA_FAILED",
  "LOGOUT", "DEVICE_REVOKED", "PATIENT_CREATED", "PATIENT_VIEWED",
  "PATIENT_MERGED", "REFERRAL_CREATED", "REFERRAL_STATUS_CHANGED",
  "REFERRAL_REJECTED", "REFERRAL_SUPPLEMENTED", "SYNC_PUSH", "SYNC_PULL",
  "MIGRATION_BLOCKED_PRE_DPIA", "DATA_EXPORTED", "MFA_ENROLLMENT_STARTED",
  "MFA_ENROLLED", "REFRESH_TOKEN_REUSE", "RBAC_FORBIDDEN", "WIPE_REQUESTED",
  "WIPE_ACKED", "CLINICAL_SUMMARY_CREATED", "CLINICAL_SUMMARY_UPDATED",
  "FOLLOW_UP_CREATED", "FOLLOW_UP_COMPLETED",
] as const;

const AUDIT_ACTIONS_AFTER = [
  ...AUDIT_ACTIONS_BEFORE,
  "TRANSPORT_UPDATE_RECORDED",
  "SYNC_CONFLICT_RESOLVED",
] as const;

function auditCheckSql(actions: readonly string[]): string {
  return `action IN (${actions.map((a) => `'${a}'`).join(",")})`;
}

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE transport_updates
      ADD COLUMN IF NOT EXISTS weather_code varchar(24) NOT NULL DEFAULT 'NORMAL',
      ADD COLUMN IF NOT EXISTS eta_at timestamptz,
      ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
      ADD COLUMN IF NOT EXISTS departed_at timestamptz,
      ADD COLUMN IF NOT EXISTS delay_category varchar(24) NOT NULL DEFAULT 'NONE',
      ADD COLUMN IF NOT EXISTS operational_delay_minutes integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'transport_updates_weather_check'
      ) THEN
        ALTER TABLE transport_updates ADD CONSTRAINT transport_updates_weather_check
        CHECK (weather_code IN ('NORMAL','HIGH_WAVE_BMKG','EXTREME_WEATHER','OTHER'));
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'transport_updates_delay_check'
      ) THEN
        ALTER TABLE transport_updates ADD CONSTRAINT transport_updates_delay_check
        CHECK (delay_category IN ('NONE','WEATHER','OPERATIONAL'));
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'transport_updates_operational_delay_check'
      ) THEN
        ALTER TABLE transport_updates ADD CONSTRAINT transport_updates_operational_delay_check
        CHECK (operational_delay_minutes >= 0);
      END IF;
    END $$;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS transport_updates_referral_time_idx
    ON transport_updates (referral_id, decision_at_device DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS transport_updates_delay_idx
    ON transport_updates (delay_category, received_at_server)
  `);

  await knex.raw(`
    ALTER TABLE sync_conflicts
      ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
      ADD COLUMN IF NOT EXISTS resolved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS resolution_strategy varchar(24),
      ADD COLUMN IF NOT EXISTS resolution_note text
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sync_conflicts_resolution_strategy_check'
      ) THEN
        ALTER TABLE sync_conflicts ADD CONSTRAINT sync_conflicts_resolution_strategy_check
        CHECK (
          resolution_strategy IS NULL OR
          resolution_strategy IN ('KEEP_SERVER','ACCEPT_CLIENT','FIELD_MERGE')
        );
      END IF;
    END $$;
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS sync_conflicts_open_idx
    ON sync_conflicts (resolution_status, received_at_server)
  `);

  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_AFTER)})
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_BEFORE)})
  `);
  await knex.raw("DROP INDEX IF EXISTS sync_conflicts_open_idx");
  await knex.raw(`
    ALTER TABLE sync_conflicts
      DROP CONSTRAINT IF EXISTS sync_conflicts_resolution_strategy_check,
      DROP COLUMN IF EXISTS resolution_note,
      DROP COLUMN IF EXISTS resolution_strategy,
      DROP COLUMN IF EXISTS resolved_by_user_id,
      DROP COLUMN IF EXISTS resolved_at
  `);
  await knex.raw("DROP INDEX IF EXISTS transport_updates_delay_idx");
  await knex.raw("DROP INDEX IF EXISTS transport_updates_referral_time_idx");
  await knex.raw(`
    ALTER TABLE transport_updates
      DROP CONSTRAINT IF EXISTS transport_updates_operational_delay_check,
      DROP CONSTRAINT IF EXISTS transport_updates_delay_check,
      DROP CONSTRAINT IF EXISTS transport_updates_weather_check,
      DROP COLUMN IF EXISTS created_by_user_id,
      DROP COLUMN IF EXISTS operational_delay_minutes,
      DROP COLUMN IF EXISTS delay_category,
      DROP COLUMN IF EXISTS departed_at,
      DROP COLUMN IF EXISTS scheduled_at,
      DROP COLUMN IF EXISTS eta_at,
      DROP COLUMN IF EXISTS weather_code
  `);
}
