import type { Knex } from "knex";

/**
 * Seed sintetis Gate 0 — DATA SINTETIS ONLY (BR-08 / AGENTS.md §7).
 * Semua nama, kode, akun, dan UUID di file ini FIKTIF untuk development.
 * Dilarang mengganti dengan data pasien/NIIK nyata. Dijaga: menolak
 * berjalan di production.
 * Jalankan via `npm run seed --workspace=@sehatkepulauan/server`.
 *
 * Akun demo & secret dummy terenkripsi dijelaskan di `server/README.md`.
 */

/** Placeholder hash: DENGAN SENGAJA bukan hash nyata (auth belum dibangun). */
export const SYNTHETIC_DEMO_PASSWORD_HASH =
  "synthetic-demo-only-bukan-hash-nyata";
/** Dummy berlabel dev (`dev-dummy-enc:v1:` + base64 teks sintetis). */
export const SYNTHETIC_DEMO_TOTP_SECRET_ENCRYPTED =
  "dev-dummy-enc:v1:c2ludGV0aWMtdG90cC1kZW1vLWJ1a3Vubnk=";

export const SYNTHETIC_ICD10 = [
  { code: "A09.9", description: "Diare dan gastroenteritis (sintetis)" },
  { code: "A90", description: "Demam berdarah dengue (sintetis)" },
  { code: "B54", description: "Malaria tak terinci (sintetis)" },
  { code: "E11.9", description: "Diabetes melitus tipe 2 (sintetis)" },
  { code: "E86.0", description: "Dehidrasi (sintetis)" },
  { code: "I10", description: "Hipertensi esensial (sintetis)" },
  { code: "I63.9", description: "Infark serebral tak terinci (sintetis)" },
  { code: "J06.9", description: "Infeksi saluran napas atas akut tak terinci (sintetis)" },
  { code: "J18.9", description: "Pneumonia, organisme tak spesifik (sintetis)" },
  { code: "K29.7", description: "Gastritis tak terinci (sintetis)" },
  { code: "K35.8", description: "Apendisitis akut lainnya (sintetis)" },
  { code: "M54.5", description: "Nyeri punggung bawah (sintetis)" },
  { code: "N39.0", description: "Infeksi saluran kemih (sintetis)" },
  { code: "O80", description: "Persalinan spontan tunggal (sintetis)" },
  { code: "O42.9", description: "Ketuban pecah dini tak terinci (sintetis)" },
  { code: "R07.9", description: "Nyeri dada lainnya (sintetis)" },
  { code: "S72.9", description: "Fraktur femur tak terinci (sintetis)" },
  { code: "T14.9", description: "Cedera tak terinci (sintetis)" },
] as const;

const FACILITY_CODES = [
  "PKM-MLK-01",
  "PKM-MLK-02",
  "RSU-MLK-01",
  "DINKES-MLK-01",
] as const;

const VILLAGE_CODES = [
  "DESA-MLK-01",
  "DESA-MLK-02",
  "DESA-MLK-03",
  "DESA-MLK-04",
  "DESA-MLK-05",
  "DESA-MLK-06",
] as const;

// UUID deterministik sintetis gaya UUID sisi klien (ADR-001).
const PATIENT_IDS = {
  p1: "20000000-0000-4000-8000-000000000001",
  p2: "20000000-0000-4000-8000-000000000002",
  p3: "20000000-0000-4000-8000-000000000003",
  p4: "20000000-0000-4000-8000-000000000004",
} as const;

const REFERRAL_IDS = {
  r1: "a1111111-1111-4111-8111-111111111111",
  r2: "a2222222-2222-4222-8222-222222222222",
  r3: "a3333333-3333-4333-8333-333333333333",
} as const;

export async function seed(knex: Knex): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Seed sintetis dilarang dijalankan di production.");
  }

  await knex("icd10_codes")
    .insert([...SYNTHETIC_ICD10])
    .onConflict("code")
    .ignore();

  // 3 fasilitas pilot + 1 kantor DINKES (fiktif).
  await knex("facilities")
    .insert([
      { code: "PKM-MLK-01", name: "Puskesmas Contoh Maluku 01 (fiktif)", facility_type: "PUSKESMAS", island: "Pulau Contoh A" },
      { code: "PKM-MLK-02", name: "Puskesmas Contoh Maluku 02 (fiktif)", facility_type: "PUSKESMAS", island: "Pulau Contoh B" },
      { code: "RSU-MLK-01", name: "RS Umum Contoh Maluku 01 (fiktif)", facility_type: "RS", island: "Pulau Contoh A" },
      { code: "DINKES-MLK-01", name: "Dinas Kesehatan Contoh (fiktif)", facility_type: "DINKES", island: "Pulau Contoh A" },
    ])
    .onConflict("code")
    .ignore();

  const facilityRows = await knex("facilities")
    .whereIn("code", [...FACILITY_CODES])
    .select("id", "code");
  const facilityIdByCode = new Map(
    facilityRows.map((f) => [f.code as string, f.id as string]),
  );
  const requireFacilityId = (code: string): string => {
    const id = facilityIdByCode.get(code);
    if (!id) throw new Error(`Fasilitas seed tidak ditemukan: ${code}`);
    return id;
  };

  // 6 desa fiktif wilayah pilot (3 per puskesmas).
  await knex("villages")
    .insert([
      { code: "DESA-MLK-01", name: "Desa Contoh 01 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh A", facility_id: requireFacilityId("PKM-MLK-01") },
      { code: "DESA-MLK-02", name: "Desa Contoh 02 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh A", facility_id: requireFacilityId("PKM-MLK-01") },
      { code: "DESA-MLK-03", name: "Desa Contoh 03 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh A", facility_id: requireFacilityId("PKM-MLK-01") },
      { code: "DESA-MLK-04", name: "Desa Contoh 04 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh B", facility_id: requireFacilityId("PKM-MLK-02") },
      { code: "DESA-MLK-05", name: "Desa Contoh 05 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh B", facility_id: requireFacilityId("PKM-MLK-02") },
      { code: "DESA-MLK-06", name: "Desa Contoh 06 (fiktif)", district: "Kecamatan Contoh", island: "Pulau Contoh B", facility_id: requireFacilityId("PKM-MLK-02") },
    ])
    .onConflict("code")
    .ignore();

  const villageRows = await knex("villages")
    .whereIn("code", [...VILLAGE_CODES])
    .select("id", "code");
  const villageIdByCode = new Map(
    villageRows.map((v) => [v.code as string, v.id as string]),
  );
  const requireVillageId = (code: string): string => {
    const id = villageIdByCode.get(code);
    if (!id) throw new Error(`Desa seed tidak ditemukan: ${code}`);
    return id;
  };

  // 4 akun demo, satu per peran. RS wajib MFA (DPIA A6 / ADR-001);
  // password_hash & TOTP di bawah dummy dev — lihat server/README.md.
  await knex("users")
    .insert([
      {
        id: "10000000-0000-4000-8000-000000000001",
        external_id: "SYN-PKM-01",
        username: "syn.pkm01",
        password_hash: SYNTHETIC_DEMO_PASSWORD_HASH,
        mfa_enabled: false,
        mfa_status: "DISABLED",
        name: "Petugas Puskesmas Sintetis",
        role: "PUSKESMAS",
        facility_id: requireFacilityId("PKM-MLK-01"),
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        external_id: "SYN-RS-01",
        username: "syn.rs01",
        password_hash: SYNTHETIC_DEMO_PASSWORD_HASH,
        mfa_enabled: true,
        mfa_status: "PENDING_ENROLLMENT",
        totp_secret_encrypted: SYNTHETIC_DEMO_TOTP_SECRET_ENCRYPTED,
        name: "Dokter RS Sintetis",
        role: "RS",
        facility_id: requireFacilityId("RSU-MLK-01"),
      },
      {
        id: "10000000-0000-4000-8000-000000000003",
        external_id: "SYN-TR-01",
        username: "syn.tr01",
        password_hash: SYNTHETIC_DEMO_PASSWORD_HASH,
        mfa_enabled: false,
        mfa_status: "DISABLED",
        name: "Pengemudi Transport Sintetis",
        role: "TRANSPORT",
        facility_id: null,
      },
      {
        id: "10000000-0000-4000-8000-000000000004",
        external_id: "SYN-DINKES-01",
        username: "syn.dinkes01",
        password_hash: SYNTHETIC_DEMO_PASSWORD_HASH,
        mfa_enabled: false,
        mfa_status: "DISABLED",
        name: "Staf Dinkes Sintetis",
        role: "DINKES",
        facility_id: requireFacilityId("DINKES-MLK-01"),
      },
    ])
    .onConflict("username")
    .ignore();

  // Pasien sintetis (tanpa NIK/akun; nama fiktif generik).
  await knex("patients")
    .insert([
      { id: PATIENT_IDS.p1, synthetic_code: "SYN-PKM-MLK-01-0001", display_name: "Pasien Sintetis 01", age_years: 54, sex: "P", village_id: requireVillageId("DESA-MLK-01") },
      { id: PATIENT_IDS.p2, synthetic_code: "SYN-PKM-MLK-01-0002", display_name: "Pasien Sintetis 02", age_years: 7, sex: "L", village_id: requireVillageId("DESA-MLK-02") },
      { id: PATIENT_IDS.p3, synthetic_code: "SYN-PKM-MLK-02-0003", display_name: "Pasien Sintetis 03", age_years: 31, sex: "P", village_id: requireVillageId("DESA-MLK-05") },
      { id: PATIENT_IDS.p4, synthetic_code: "SYN-PKM-MLK-02-0004", display_name: "Pasien Sintetis 04", age_years: 68, sex: "L", village_id: requireVillageId("DESA-MLK-06") },
    ])
    .onConflict("id")
    .ignore();

  // Rujukan sintetis. REF-SYN-0002 adalah contoh F4: data klinis selain
  // keluhan masih null dan menyusul lewat supplement.
  await knex("referrals")
    .insert([
      {
        id: REFERRAL_IDS.r1,
        referral_code: "REF-SYN-0001",
        patient_id: PATIENT_IDS.p1,
        from_facility_id: requireFacilityId("PKM-MLK-01"),
        to_facility_id: requireFacilityId("RSU-MLK-01"),
        status: "SENT",
        urgency: "MENDESAK",
        weather_code: "NORMAL",
        age_years: 54,
        sex: "P",
        chief_complaint: "Nyeri dada sejak 30 menit (sintetis)",
        working_diagnosis: "Nyeri dada tak terinci (sintetis)",
        icd10_code: "R07.9",
        vital_signs: "TD 120/80 mmHg, SpO2 98% (sintetis)",
        treatments_given: "Oksigen dan pemantauan (sintetis)",
        referral_reason: "Perlu evaluasi jantung di RS (sintetis)",
        client_mutation_id: "syn-mutasi-0001",
        device_id: "synthetic-device-0001",
        decision_at_device: new Date("2026-01-01T08:00:00+09:00"),
        received_at_server: new Date("2026-01-01T11:30:00+09:00"),
      },
      {
        id: REFERRAL_IDS.r2,
        referral_code: "REF-SYN-0002",
        patient_id: PATIENT_IDS.p3,
        from_facility_id: requireFacilityId("PKM-MLK-02"),
        to_facility_id: requireFacilityId("RSU-MLK-01"),
        status: "IN_TRANSIT",
        urgency: "GAWAT_DARURAT",
        weather_code: "HIGH_WAVE_BMKG",
        age_years: 31,
        sex: "P",
        chief_complaint: "Sesak napas berat (sintetis)",
        working_diagnosis: null,
        icd10_code: null,
        vital_signs: null,
        treatments_given: null,
        referral_reason: null,
        client_mutation_id: "syn-mutasi-0002",
        device_id: "synthetic-device-0002",
        decision_at_device: new Date("2026-01-02T06:15:00+09:00"),
        received_at_server: new Date("2026-01-02T06:40:00+09:00"),
      },
      {
        id: REFERRAL_IDS.r3,
        referral_code: "REF-SYN-0003",
        patient_id: PATIENT_IDS.p2,
        from_facility_id: requireFacilityId("PKM-MLK-01"),
        to_facility_id: requireFacilityId("RSU-MLK-01"),
        status: "CONFIRMED",
        urgency: "RUTIN",
        weather_code: "NORMAL",
        age_years: 7,
        sex: "L",
        chief_complaint: "Batuk dan demam sejak dua hari (sintetis)",
        working_diagnosis: "Pneumonia (sintetis)",
        icd10_code: "J18.9",
        vital_signs: "Suhu 38,1 derajat, SpO2 97% (sintetis)",
        treatments_given: "Antibiotik dosis pertama (sintetis)",
        referral_reason: "Perlu observasi di RS (sintetis)",
        client_mutation_id: "syn-mutasi-0003",
        device_id: "synthetic-device-0001",
        decision_at_device: new Date("2026-01-03T09:00:00+09:00"),
        received_at_server: new Date("2026-01-03T09:20:00+09:00"),
      },
    ])
    .onConflict("id")
    .ignore();

  // Contoh audit append-only untuk rujukan sintetis (idempoten per seed).
  const existingAudit = await knex("audit_logs")
    .where({ action: "REFERRAL_CREATED", entity_id: REFERRAL_IDS.r1 })
    .first("id");
  if (!existingAudit) {
    await knex("audit_logs").insert([
      {
        actor_user_id: "10000000-0000-4000-8000-000000000001",
        actor_role: "PUSKESMAS",
        action: "REFERRAL_CREATED",
        entity_type: "REFERRAL",
        entity_id: REFERRAL_IDS.r1,
        metadata: { synthetic: true, referral_code: "REF-SYN-0001" },
      },
      {
        actor_user_id: "10000000-0000-4000-8000-000000000001",
        actor_role: "PUSKESMAS",
        action: "REFERRAL_CREATED",
        entity_type: "REFERRAL",
        entity_id: REFERRAL_IDS.r2,
        metadata: { synthetic: true, referral_code: "REF-SYN-0002" },
      },
    ]);
  }
}
