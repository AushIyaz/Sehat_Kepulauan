import type { Knex } from "knex";

/**
 * Migrasi F8 (Prompt 1A) — keamanan auth: MFA TOTP, perangkat/sesi
 * remote wipe, dan perluasan aksi audit. BUKAN migrasi F10 (BR-08):
 * migrasi ini tidak menyentuh `migration_batches`/`dpia_approved`.
 *
 * Idempoten: semua DDL memakai IF NOT EXISTS / DO-block, sehingga aman
 * dijalankan pada DB yang sudah ter-migrate Gate 0 dan ter-seed.
 * `down` mengembalikan skema ke bentuk Gate 0.
 */
const AUDIT_ACTIONS_GATE0 = [
  "LOGIN_SUCCESS", "LOGIN_FAILED", "MFA_VERIFIED", "MFA_FAILED",
  "LOGOUT", "DEVICE_REVOKED", "PATIENT_CREATED", "PATIENT_MERGED",
  "REFERRAL_CREATED", "REFERRAL_STATUS_CHANGED", "REFERRAL_REJECTED",
  "REFERRAL_SUPPLEMENTED", "SYNC_PUSH", "SYNC_PULL",
  "MIGRATION_BLOCKED_PRE_DPIA", "DATA_EXPORTED",
] as const;

const AUDIT_ACTIONS_F8 = [
  ...AUDIT_ACTIONS_GATE0,
  "MFA_ENROLLMENT_STARTED",
  "MFA_ENROLLED",
  "REFRESH_TOKEN_REUSE",
  "RBAC_FORBIDDEN",
  "WIPE_REQUESTED",
  "WIPE_ACKED",
] as const;

function auditCheckSql(actions: readonly string[]): string {
  const list = actions.map((a) => `'${a}'`).join(",");
  return `action IN (${list})`;
}

export async function up(knex: Knex): Promise<void> {
  // --- users: status MFA, anti-replay TOTP, versi token ---
  await knex.raw(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS mfa_status varchar(24) NOT NULL DEFAULT 'DISABLED',
      ADD COLUMN IF NOT EXISTS mfa_last_verified_step bigint,
      ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz,
      ADD COLUMN IF NOT EXISTS mfa_enrolled_at timestamptz,
      ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0
  `);
  // Dummy seed Gate 0 ("dev-dummy-enc:...") bukan ciphertext AES-GCM yang
  // valid untuk format F8 — normalisasi agar tidak pernah dipakai verifikasi.
  await knex.raw(`
    UPDATE users SET totp_secret_encrypted = NULL
    WHERE totp_secret_encrypted LIKE 'dev-dummy-enc:%'
  `);
  await knex.raw(`
    UPDATE users SET mfa_status = CASE
      WHEN totp_secret_encrypted IS NOT NULL THEN 'PENDING_VERIFICATION'
      WHEN mfa_enabled OR role = 'RS' THEN 'PENDING_ENROLLMENT'
      ELSE 'DISABLED'
    END
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_mfa_status_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_mfa_status_check
        CHECK (mfa_status IN ('DISABLED','PENDING_ENROLLMENT','PENDING_VERIFICATION','ENABLED'));
      END IF;
    END $$;
  `);

  // --- devices: registrasi perangkat + lifecycle remote wipe ---
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS devices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      device_id varchar(128) NOT NULL UNIQUE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      display_name varchar(128),
      status varchar(24) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE','REVOKED','WIPE_PENDING','WIPED')),
      session_version integer NOT NULL DEFAULT 0,
      revoke_reason text,
      wipe_requested_at timestamptz,
      wipe_acked_at timestamptz,
      last_seen_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS devices_user_status_idx ON devices (user_id, status)",
  );
  // Backfill perangkat yang sudah dicabut pada era Gate 0.
  await knex.raw(`
    INSERT INTO devices (device_id, user_id, status, revoke_reason, created_at, updated_at)
    SELECT device_id, user_id, 'REVOKED', reason, created_at, updated_at
    FROM revoked_devices
    WHERE user_id IS NOT NULL
    ON CONFLICT (device_id) DO NOTHING
  `);

  // --- recovery codes MFA: hash sekali pakai ---
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash varchar(128) NOT NULL,
      used_at timestamptz,
      expires_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS mfa_recovery_user_idx ON mfa_recovery_codes (user_id, used_at)",
  );

  // --- refresh_tokens: keluarga sesi (sid) + rotasi ---
  await knex.raw(`
    ALTER TABLE refresh_tokens
      ADD COLUMN IF NOT EXISTS sid uuid,
      ADD COLUMN IF NOT EXISTS device_record_id uuid REFERENCES devices(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS replaced_by_id uuid REFERENCES refresh_tokens(id) ON DELETE SET NULL
  `);
  await knex.raw("UPDATE refresh_tokens SET sid = id WHERE sid IS NULL");
  await knex.raw(
    "CREATE INDEX IF NOT EXISTS refresh_tokens_sid_idx ON refresh_tokens (sid)",
  );

  // --- audit_logs: perluasan aksi F8 (trigger append-only tidak diubah) ---
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_F8)})
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check");
  await knex.raw(`
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check
    CHECK (${auditCheckSql(AUDIT_ACTIONS_GATE0)})
  `);
  await knex.raw("DROP INDEX IF EXISTS refresh_tokens_sid_idx");
  await knex.raw(`
    ALTER TABLE refresh_tokens
      DROP COLUMN IF EXISTS replaced_by_id,
      DROP COLUMN IF EXISTS device_record_id,
      DROP COLUMN IF EXISTS sid
  `);
  await knex.raw("DROP TABLE IF EXISTS mfa_recovery_codes");
  await knex.raw("DROP INDEX IF EXISTS devices_user_status_idx");
  await knex.raw("DROP TABLE IF EXISTS devices");
  await knex.raw(`
    ALTER TABLE users
      DROP CONSTRAINT IF EXISTS users_mfa_status_check,
      DROP COLUMN IF EXISTS token_version,
      DROP COLUMN IF EXISTS mfa_enrolled_at,
      DROP COLUMN IF EXISTS mfa_verified_at,
      DROP COLUMN IF EXISTS mfa_last_verified_step,
      DROP COLUMN IF EXISTS mfa_status
  `);
}
