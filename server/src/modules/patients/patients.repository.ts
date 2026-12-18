import type { Knex } from "knex";
import { db } from "../../db/knex.js";

/** Baris pasien lengkap (kolom PII hanya dipakai internal, tak pernah dikirim mentah). */
export interface PatientRow {
  id: string;
  synthetic_code: string;
  full_name: string | null;
  age_years: number | null;
  birth_date: Date | string | null;
  sex: "L" | "P" | null;
  village_code: string | null;
  village_id: string | null;
  is_temp_id: boolean;
  nik_hash: string | null;
  nik_encrypted: string | null;
  contact_encrypted: string | null;
  origin_facility_id: string | null;
  origin_facility_code: string | null;
  merged_into_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export type DbTarget = Knex | Knex.Transaction;

function patientSelect(target: DbTarget) {
  return target("patients as p")
    .leftJoin("villages as v", "v.id", "p.village_id")
    .leftJoin("facilities as f", "f.id", "p.origin_facility_id")
    .select(
      "p.id",
      "p.synthetic_code",
      "p.display_name as full_name",
      "p.age_years",
      // Format stabil YYYY-MM-DD: DATE dari pg bisa menjadi Date local-midnight.
      target.raw("to_char(p.birth_date, 'YYYY-MM-DD') as birth_date"),
      "p.sex",
      "v.code as village_code",
      "p.village_id",
      "p.is_temp_id",
      "p.nik_hash",
      "p.nik_encrypted",
      "p.contact_encrypted",
      "p.origin_facility_id",
      "f.code as origin_facility_code",
      "p.merged_into_id",
      "p.created_at",
      "p.updated_at",
    );
}

export async function findPatientRow(
  id: string,
  target: DbTarget = db,
): Promise<PatientRow | undefined> {
  return (await patientSelect(target).where("p.id", id).first()) as
    | PatientRow
    | undefined;
}

/**
 * Kandidat dedup: seluruh pasien aktif. Skala pilot Iterasi 1 kecil dan
 * pencocokan nama dilakukan di aplikasi; batas 2000 menjaga memori.
 */
export async function findMatchCandidateRows(
  excludePatientId?: string,
): Promise<PatientRow[]> {
  const query = patientSelect(db)
    .whereNull("p.merged_into_id")
    .orderBy("p.updated_at", "desc")
    .limit(2000);
  if (excludePatientId) query.whereNot("p.id", excludePatientId);
  return (await query) as PatientRow[];
}

export async function findPatientByNikHash(
  nikHash: string,
  target: DbTarget = db,
): Promise<{ id: string } | undefined> {
  return target("patients")
    .where({ nik_hash: nikHash })
    .whereNull("merged_into_id")
    .first("id");
}

export async function insertPatient(
  row: Record<string, unknown>,
  target: DbTarget = db,
): Promise<PatientRow> {
  const [inserted] = await target("patients")
    .insert(row)
    .returning("id");
  const id = (inserted as { id: string }).id;
  return (await findPatientRow(id, target)) as PatientRow;
}

export async function findVillageByCode(
  code: string,
): Promise<{ id: string; code: string } | undefined> {
  return db("villages").where({ code }).first("id", "code");
}

export async function findFacilityById(
  id: string,
): Promise<{ id: string; code: string; facility_type: string } | undefined> {
  return db("facilities").where({ id }).first("id", "code", "facility_type");
}

/** Kunci baris pasien untuk merge (dipanggil di dalam transaksi service). */
export async function lockPatients(
  trx: Knex.Transaction,
  ids: string[],
): Promise<PatientRow[]> {
  return (await trx("patients").whereIn("id", ids).forUpdate()) as PatientRow[];
}
