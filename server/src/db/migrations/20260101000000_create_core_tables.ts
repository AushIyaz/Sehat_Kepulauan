import type { Knex } from "knex";

/**
 * Migrasi awal Iterasi 1 + penguncian Gate 0 Teknis — entitas inti
 * SehatKepulauan. Belum pernah diterapkan ke database bersama; untuk
 * database lokal yang sudah ter-migrasi versi scaffolding, jalankan
 * `migrate:rollback` lalu `migrate` ulang (data dev bersifat sintetis).
 *
 * Catatan penting:
 * - TIDAK ADA tabel `sync_queue` di PostgreSQL. Antrean store-and-forward
 *   (>= 72 jam) hidup hanya di IndexedDB klien (AGENTS.md §1).
 * - `decision_at_device` (klien) dan `received_at_server` (server)
 *   dipisahkan di setiap entitas transaksional (BR-05).
 * - `audit_logs` append-only: trigger menolak UPDATE/DELETE (AGENTS.md §6).
 * - Pasien tanpa akun/login: tidak ada tabel/users login pasien.
 * - `patient_id`/`referral_id` UUID dapat dibuat klien (bukan
 *   auto-increment server); default `gen_random_uuid()` hanya fallback.
 * - Payload memakai `from_facility_code`/`to_facility_code`; DB menyimpan
 *   FK `from_facility_id`/`to_facility_id` yang dipetakan dari kolom
 *   unik `facilities.code`.
 * - Sesi/perangkat dapat dicabut: `refresh_tokens` (hash token, revocable)
 *   + `revoked_devices`. Mutasi retry aman via `idempotency_keys`.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  // Referensi ICD-10 kecil untuk seed/validasi awal (master sederhana).
  await knex.schema.createTable("icd10_codes", (t) => {
    t.string("code", 16).primary();
    t.string("description").notNullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable("facilities", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    // Kode unik stabil, cth. PKM-MLK-01, RSU-MLK-01, DINKES-MLK-01.
    t.string("code", 64).notNullable().unique();
    t.string("name").notNullable();
    t.string("facility_type", 24).notNullable()
      .checkIn(["PUSKESMAS", "RS", "DINKES"], "facilities_type_check");
    t.string("island").nullable();
    t.boolean("is_active").notNullable().defaultTo(true);
    t.timestamps(true, true);
  });

  await knex.schema.createTable("villages", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("code", 64).notNullable().unique();
    t.string("name").notNullable();
    t.string("district").nullable();
    t.string("island").nullable();
    t.uuid("facility_id").nullable().references("id").inTable("facilities").onDelete("SET NULL");
    t.timestamps(true, true);
  });

  await knex.schema.createTable("users", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("facility_id").nullable().references("id").inTable("facilities").onDelete("SET NULL");
    // Role pengguna internal saja. Pasien tidak punya baris di sini.
    t.string("role", 24).notNullable()
      .checkIn(["PUSKESMAS", "RS", "TRANSPORT", "DINKES"], "users_role_check");
    t.string("username", 64).notNullable().unique();
    // Hash kredensial. Seed dev memakai placeholder dummy yang JELAS
    // bukan hash nyata (lihat server/README.md) sampai service auth dibangun.
    t.text("password_hash").notNullable();
    // MFA per user/role (DPIA A6): RS wajib true (check di bawah);
    // PUSKESMAS/DINKES diatur seed/env.
    t.boolean("mfa_enabled").notNullable().defaultTo(false);
    // Secret TOTP terenkripsi. Seed dev: dummy berlabel dev-only.
    t.text("totp_secret_encrypted").nullable();
    t.string("name").notNullable();
    t.string("external_id", 64).nullable().unique();
    t.boolean("is_active").notNullable().defaultTo(true);
    t.timestamps(true, true);
  });
  await knex.raw(`
    ALTER TABLE users
    ADD CONSTRAINT users_rs_mfa_required_check
    CHECK (role <> 'RS' OR mfa_enabled = true)
  `);

  // Sesi revocable: hanya HASH refresh token yang disimpan (7 hari, ADR-001).
  await knex.schema.createTable("refresh_tokens", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("user_id").notNullable().references("id").inTable("users").onDelete("CASCADE");
    t.string("device_id", 128).nullable();
    t.string("token_hash", 128).notNullable().unique();
    t.dateTime("expires_at").notNullable();
    t.dateTime("revoked_at").nullable();
    t.timestamps(true, true);
    t.index(["user_id", "device_id"]);
    t.index(["expires_at"]);
  });

  // Pencabutan perangkat total: semua sesi perangkat ditolak (DEVICE_REVOKED).
  await knex.schema.createTable("revoked_devices", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("device_id", 128).notNullable().unique();
    t.uuid("user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    t.text("reason").nullable();
    t.dateTime("revoked_at").notNullable().defaultTo(knex.fn.now());
    t.timestamps(true, true);
  });

  // Dedup mutasi retry offline per (key, endpoint).
  await knex.schema.createTable("idempotency_keys", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("key", 128).notNullable();
    t.uuid("user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    t.string("endpoint", 128).notNullable();
    // Hash payload peminta: key sama + hash beda -> IDEMPOTENCY_CONFLICT.
    t.string("request_hash", 64).nullable();
    t.integer("response_status").nullable();
    t.jsonb("response_body").nullable();
    t.timestamps(true, true);
    t.unique(["key", "endpoint"], "idempotency_keys_key_endpoint_unique");
  });

  await knex.schema.createTable("patients", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    // Dev/testing wajib sintetis: awali kode dengan SYN- pada seed.
    t.string("synthetic_code", 64).notNullable().unique();
    t.string("display_name").nullable();
    t.integer("age_years").nullable()
      .checkBetween([0, 130], "patients_age_check");
    t.string("sex", 1).nullable().checkIn(["L", "P"], "patients_sex_check");
    t.uuid("village_id").nullable().references("id").inTable("villages").onDelete("SET NULL");
    t.timestamps(true, true);
  });

  await knex.schema.createTable("referrals", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("referral_code", 64).notNullable().unique();
    t.uuid("patient_id").notNullable().references("id").inTable("patients").onDelete("RESTRICT");
    // FK hasil pemetaan from_facility_code / to_facility_code (facilities.code).
    t.uuid("from_facility_id").notNullable().references("id").inTable("facilities").onDelete("RESTRICT");
    t.uuid("to_facility_id").notNullable().references("id").inTable("facilities").onDelete("RESTRICT");
    t.string("status", 32).notNullable().defaultTo("PENDING_SYNC")
      .checkIn(
        ["DRAFT_LOCAL", "PENDING_SYNC", "SENT", "CONFIRMED", "REJECTED", "IN_TRANSIT", "ARRIVED", "SERVED", "CANCELLED"],
        "referrals_status_check",
      );
    // Urgensi baku Gate 0; GAWAT_DARURAT mengaktifkan F4 (BR-03).
    t.string("urgency", 24).notNullable().defaultTo("RUTIN")
      .checkIn(["GAWAT_DARURAT", "MENDESAK", "RUTIN"], "referrals_urgency_check");
    t.string("weather_code", 24).notNullable().defaultTo("NORMAL")
      .checkIn(
        ["NORMAL", "HIGH_WAVE_BMKG", "EXTREME_WEATHER", "OTHER"],
        "referrals_weather_check",
      );
    // Snapshot demografi pada saat rujukan (elemen minimum USIA_JENIS_KELAMIN).
    t.integer("age_years").nullable()
      .checkBetween([0, 130], "referrals_age_check");
    t.string("sex", 1).nullable().checkIn(["L", "P"], "referrals_sex_check");
    // Kolom klinis nullable: rujukan GAWAT_DARURAT boleh menyusul via supplement (F4).
    t.text("chief_complaint").nullable();
    t.text("working_diagnosis").nullable();
    t.string("icd10_code", 16).nullable().references("code").inTable("icd10_codes").onDelete("SET NULL");
    t.text("vital_signs").nullable();
    t.text("treatments_given").nullable();
    t.text("referral_reason").nullable();
    t.text("clinical_notes").nullable();
    // Penolakan non-darurat wajib alasan + alternatif (BR-04, ditegakkan DB di bawah).
    t.string("rejection_reason_code", 48).nullable()
      .checkIn(
        ["BED_FULL", "SPECIALIST_UNAVAILABLE", "EQUIPMENT_UNAVAILABLE", "OUTSIDE_CAPABILITY", "OTHER_WITH_NOTE"],
        "referrals_rejection_reason_check",
      );
    t.text("rejection_alternative").nullable();
    t.text("rejection_note").nullable();
    t.string("client_mutation_id", 128).nullable().unique();
    t.string("idempotency_key", 128).nullable().unique();
    t.string("device_id", 128).nullable();
    // BR-05: cap waktu perangkat vs server — jangan saling menimpa.
    t.dateTime("decision_at_device").notNullable();
    t.dateTime("received_at_server").nullable();
    t.timestamps(true, true);
    t.index(["to_facility_id", "status"]);
    t.index(["decision_at_device"]);
  });
  await knex.raw(`
    ALTER TABLE referrals
    ADD CONSTRAINT referrals_rejection_complete_check
    CHECK (status <> 'REJECTED' OR (rejection_reason_code IS NOT NULL AND rejection_alternative IS NOT NULL))
  `);
  await knex.raw(`
    ALTER TABLE referrals
    ADD CONSTRAINT referrals_facilities_differ_check
    CHECK (from_facility_id <> to_facility_id)
  `);

  await knex.schema.createTable("clinical_summaries", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("referral_id").notNullable().unique().references("id").inTable("referrals").onDelete("CASCADE");
    t.uuid("author_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    t.text("summary").notNullable();
    t.string("icd10_code", 16).nullable().references("code").inTable("icd10_codes").onDelete("SET NULL");
    t.dateTime("decision_at_device").notNullable();
    t.dateTime("received_at_server").nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable("transport_updates", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("referral_id").notNullable().references("id").inTable("referrals").onDelete("CASCADE");
    t.string("vehicle_code", 64).nullable();
    t.string("status", 32).notNullable()
      .checkIn(
        ["MENUNGGU", "MENUJU_PUSKESMAS", "MENJEMPUT_PASIEN", "MENUJU_RS", "TIBA_DI_RS", "SELESAI", "DIBATALKAN"],
        "transport_updates_status_check",
      );
    t.decimal("latitude", 9, 6).nullable();
    t.decimal("longitude", 9, 6).nullable();
    t.text("note").nullable();
    t.string("client_mutation_id", 128).nullable().unique();
    t.dateTime("decision_at_device").notNullable();
    t.dateTime("received_at_server").nullable();
    t.timestamps(true, true);
    t.index(["referral_id", "decision_at_device"]);
  });

  await knex.schema.createTable("follow_ups", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("referral_id").notNullable().references("id").inTable("referrals").onDelete("CASCADE");
    t.date("scheduled_date").nullable();
    t.string("status", 32).notNullable().defaultTo("DIPESAN")
      .checkIn(["DIPESAN", "DILAKSANAKAN", "TIDAK_DILAKSANAKAN"], "follow_ups_status_check");
    t.text("notes").nullable();
    t.string("client_mutation_id", 128).nullable().unique();
    t.dateTime("decision_at_device").notNullable();
    t.dateTime("received_at_server").nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable("sync_conflicts", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("referral_id").nullable().references("id").inTable("referrals").onDelete("CASCADE");
    t.uuid("entity_id").nullable();
    t.string("entity_type", 64).notNullable();
    t.string("conflict_type", 32).notNullable()
      .checkIn(
        ["STATUS_COLLISION", "FIELD_MISMATCH", "VERSION_MISMATCH", "DUPLICATE_IDENTITY"],
        "sync_conflicts_type_check",
      );
    t.jsonb("client_payload").notNullable();
    t.jsonb("server_payload").nullable();
    t.string("resolution_status", 32).notNullable().defaultTo("TERBUKA");
    t.dateTime("decision_at_device").nullable();
    t.dateTime("received_at_server").nullable();
    t.timestamps(true, true);
  });

  // BR-08: dpia_approved default false — commit batch F10 diblokir selama false.
  await knex.schema.createTable("migration_batches", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("batch_code", 64).notNullable().unique();
    t.string("period", 16).nullable();
    t.uuid("facility_id").nullable().references("id").inTable("facilities").onDelete("SET NULL");
    t.boolean("dpia_approved").notNullable().defaultTo(false);
    t.string("status", 32).notNullable().defaultTo("DRAF");
    t.dateTime("submitted_at").nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable("migration_audit_samples", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("migration_batch_id").notNullable().references("id").inTable("migration_batches").onDelete("CASCADE");
    t.uuid("referral_id").nullable().references("id").inTable("referrals").onDelete("SET NULL");
    t.string("audit_result", 32).nullable();
    t.text("notes").nullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable("audit_logs", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("actor_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    t.string("actor_role", 24).nullable();
    t.string("action", 64).notNullable()
      .checkIn(
        ["LOGIN_SUCCESS", "LOGIN_FAILED", "MFA_VERIFIED", "MFA_FAILED", "LOGOUT", "DEVICE_REVOKED", "PATIENT_CREATED", "PATIENT_MERGED", "REFERRAL_CREATED", "REFERRAL_STATUS_CHANGED", "REFERRAL_REJECTED", "REFERRAL_SUPPLEMENTED", "SYNC_PUSH", "SYNC_PULL", "MIGRATION_BLOCKED_PRE_DPIA", "DATA_EXPORTED"],
        "audit_logs_action_check",
      );
    t.string("entity_type", 64).notNullable();
    t.string("entity_id", 64).nullable();
    t.jsonb("metadata").nullable();
    // BR-05 untuk jejak audit: waktu server saja.
    t.dateTime("received_at_server").notNullable().defaultTo(knex.fn.now());
    t.timestamps(true, true);
    t.index(["entity_type", "entity_id"]);
    t.index(["received_at_server"]);
  });

  // Append-only di level DB: tolak UPDATE & DELETE pada audit_logs.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION reject_audit_log_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs bersifat append-only: operasi % dilarang', TG_OP
        USING ERRCODE = 'object_not_in_prerequisite_state';
    END;
    $$ LANGUAGE plpgsql;
  `);
  await knex.raw(`
    CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs");
  await knex.raw("DROP FUNCTION IF EXISTS reject_audit_log_mutation()");
  await knex.schema.dropTableIfExists("audit_logs");
  await knex.schema.dropTableIfExists("migration_audit_samples");
  await knex.schema.dropTableIfExists("migration_batches");
  await knex.schema.dropTableIfExists("sync_conflicts");
  await knex.schema.dropTableIfExists("follow_ups");
  await knex.schema.dropTableIfExists("transport_updates");
  await knex.schema.dropTableIfExists("clinical_summaries");
  await knex.schema.dropTableIfExists("referrals");
  await knex.schema.dropTableIfExists("patients");
  await knex.schema.dropTableIfExists("idempotency_keys");
  await knex.schema.dropTableIfExists("revoked_devices");
  await knex.schema.dropTableIfExists("refresh_tokens");
  await knex.schema.dropTableIfExists("users");
  await knex.schema.dropTableIfExists("villages");
  await knex.schema.dropTableIfExists("facilities");
  await knex.schema.dropTableIfExists("icd10_codes");
}
