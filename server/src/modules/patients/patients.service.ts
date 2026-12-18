import { randomBytes } from "node:crypto";
import type {
  CreatePatientInput,
  MatchCheckRequest,
  MatchCheckResponse,
  MergePatientInput,
  MergePatientResponse,
  PatientDetail,
  PatientSummary,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import {
  canAccessPatient,
  denyFacilityAccess,
  requireFacility,
} from "../../lib/facilityAccess.js";
import {
  decryptPii,
  encryptPii,
  hashNik,
  maskContact,
  maskNik,
} from "../../lib/pii.js";
import { scoreCandidate } from "../../lib/patientMatch.js";
import {
  findFacilityById,
  findMatchCandidateRows,
  findPatientByNikHash,
  findPatientRow,
  findVillageByCode,
  insertPatient,
  lockPatients,
  type PatientRow,
} from "./patients.repository.js";

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateOnly(value: Date | string | null): string | null {
  if (value === null) return null;
  const iso = value instanceof Date ? value.toISOString() : String(value);
  return iso.slice(0, 10);
}

/** PII hanya pernah keluar dalam bentuk tersamar; gagal dekripsi -> bintang. */
function maskedSecrets(row: PatientRow): {
  nik_masked: string | null;
  contact_masked: string | null;
} {
  let nik_masked: string | null = null;
  let contact_masked: string | null = null;
  try {
    if (row.nik_encrypted) nik_masked = maskNik(decryptPii(row.nik_encrypted));
  } catch {
    nik_masked = "****";
  }
  try {
    if (row.contact_encrypted) {
      contact_masked = maskContact(decryptPii(row.contact_encrypted));
    }
  } catch {
    contact_masked = "****";
  }
  return { nik_masked, contact_masked };
}

function toSummary(row: PatientRow): PatientSummary {
  return {
    id: row.id,
    synthetic_code: row.synthetic_code,
    full_name: row.full_name,
    age_years: row.age_years,
    birth_date: dateOnly(row.birth_date),
    sex: row.sex,
    village_code: row.village_code,
    is_temp_id: row.is_temp_id,
    ...maskedSecrets(row),
  };
}

function toDetail(row: PatientRow): PatientDetail {
  return {
    ...toSummary(row),
    origin_facility_code: row.origin_facility_code,
    merged_into_id: row.merged_into_id,
    created_at: toIso(row.created_at) as string,
    updated_at: toIso(row.updated_at) as string,
  };
}

/** Kandidat duplikat dua faktor, terurut skor. PII selalu tersamar. */
export async function matchCheck(
  input: MatchCheckRequest,
  _auth: AuthContext,
): Promise<MatchCheckResponse> {
  const nikHash = input.nik ? hashNik(input.nik) : undefined;
  const rows = await findMatchCandidateRows(input.exclude_patient_id);
  const byId = new Map(rows.map((row) => [row.id, row]));

  const scored = rows
    .map((row) =>
      scoreCandidate(
        {
          full_name: input.full_name,
          ...(nikHash ? { nik_hash: nikHash } : {}),
          ...(input.birth_date ? { birth_date: input.birth_date } : {}),
          ...(input.age_years !== undefined ? { age_years: input.age_years } : {}),
          ...(input.sex ? { sex: input.sex } : {}),
          ...(input.village_code ? { village_code: input.village_code } : {}),
        },
        {
          id: row.id,
          full_name: row.full_name,
          nik_hash: row.nik_hash,
          birth_date: dateOnly(row.birth_date),
          age_years: row.age_years,
          sex: row.sex,
          village_code: row.village_code,
        },
      ),
    )
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  return {
    candidates: scored.map((candidate) => {
      const row = byId.get(candidate.id) as PatientRow;
      return {
        ...toSummary(row),
        match_score: candidate.score,
        match_reasons: candidate.reasons,
      };
    }),
  };
}

export async function createPatient(
  input: CreatePatientInput,
  auth: AuthContext,
): Promise<PatientDetail> {
  const facilityId = requireFacility(auth);
  const facility = await findFacilityById(facilityId);
  if (!facility) {
    throw new ApiError(403, "FORBIDDEN", "Fasilitas akun tidak ditemukan.");
  }
  const village = input.village_code
    ? await findVillageByCode(input.village_code)
    : undefined;
  if (input.village_code && !village) {
    throw new ApiError(400, "VALIDATION_ERROR", "Kode desa tidak ditemukan.");
  }

  const nikHash = input.nik ? hashNik(input.nik) : null;
  if (nikHash) {
    const existing = await findPatientByNikHash(nikHash);
    if (existing) {
      throw new ApiError(
        409,
        "CONFLICT",
        "NIK sudah terdaftar pada pasien aktif. Gunakan match-check lalu merge bila duplikat.",
        { reason: "NIK_EXISTS" },
      );
    }
  }

  const syntheticCode =
    input.synthetic_code ??
    `SYN-${facility.code}-${randomBytes(3).toString("hex").toUpperCase()}`;

  try {
    const row = await db.transaction(async (trx) => {
      const inserted = await insertPatient(
        {
          id: input.patient_id,
          synthetic_code: syntheticCode,
          display_name: input.full_name,
          age_years: input.age_years ?? null,
          sex: input.sex ?? null,
          birth_date: input.birth_date ?? null,
          village_id: village?.id ?? null,
          is_temp_id: input.temp_id_flag,
          nik_hash: nikHash,
          nik_encrypted: input.nik ? encryptPii(input.nik) : null,
          contact_encrypted: input.contact ? encryptPii(input.contact) : null,
          origin_facility_id: facilityId,
          created_by_user_id: auth.userId,
        },
        trx,
      );
      await writeAudit(
        {
          actorUserId: auth.userId,
          actorRole: auth.role,
          action: "PATIENT_CREATED",
          entityType: "PATIENT",
          entityId: inserted.id,
          metadata: {
            temp_id: inserted.is_temp_id,
            has_nik: Boolean(nikHash),
            has_contact: Boolean(input.contact),
          },
        },
        trx,
      );
      return inserted;
    });
    return toDetail(row);
  } catch (error) {
    const pgCode = (error as { code?: string }).code;
    if (pgCode === "23505") {
      throw new ApiError(
        409,
        "CONFLICT",
        "Pasien dengan ID/NIK tersebut sudah ada.",
        { reason: "DUPLICATE" },
      );
    }
    throw error;
  }
}

export async function getPatient(
  id: string,
  auth: AuthContext,
): Promise<PatientDetail> {
  const row = await findPatientRow(id);
  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Pasien tidak ditemukan.");
  }
  if (auth.role !== "DINKES") {
    const allowed = await canAccessPatient(auth, id);
    if (!allowed) {
      await denyFacilityAccess(auth, "PATIENT", id, `/api/v1/patients/${id}`);
    }
  }
  await writeAudit({
    actorUserId: auth.userId,
    actorRole: auth.role,
    action: "PATIENT_VIEWED",
    entityType: "PATIENT",
    entityId: id,
    metadata: { via: "detail", role: auth.role },
  });
  return toDetail(row);
}

export async function mergePatients(
  input: MergePatientInput,
  auth: AuthContext,
): Promise<MergePatientResponse> {
  if (auth.role !== "DINKES") {
    throw new ApiError(403, "FORBIDDEN", "Hanya DINKES yang berwenang menggabungkan pasien.");
  }
  return db.transaction(async (trx) => {
    const rows = await lockPatients(trx, [
      input.primary_patient_id,
      input.duplicate_patient_id,
    ]);
    if (rows.length !== 2) {
      throw new ApiError(404, "NOT_FOUND", "Pasien primer/duplikat tidak ditemukan.");
    }
    const primary = rows.find((r) => r.id === input.primary_patient_id);
    const duplicate = rows.find((r) => r.id === input.duplicate_patient_id);
    if (!primary || !duplicate) {
      throw new ApiError(404, "NOT_FOUND", "Pasien primer/duplikat tidak ditemukan.");
    }
    if (primary.merged_into_id || duplicate.merged_into_id) {
      throw new ApiError(409, "CONFLICT", "Pasien sudah pernah digabungkan.");
    }

    const reassigned = await trx("referrals")
      .where({ patient_id: input.duplicate_patient_id })
      .update({ patient_id: input.primary_patient_id });
    // Anak merge lama diarahkan langsung ke primer agar rantai tidak menggantung.
    await trx("patients")
      .where({ merged_into_id: input.duplicate_patient_id })
      .update({ merged_into_id: input.primary_patient_id });
    await trx("patients").where({ id: input.duplicate_patient_id }).update({
      merged_into_id: input.primary_patient_id,
      merged_at: new Date(),
    });

    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "PATIENT_MERGED",
        entityType: "PATIENT",
        entityId: input.primary_patient_id,
        metadata: {
          primary_patient_id: input.primary_patient_id,
          merged_patient_id: input.duplicate_patient_id,
          referrals_reassigned: reassigned,
          decision_at_device: input.decision_at_device,
        },
      },
      trx,
    );

    return {
      primary_patient_id: input.primary_patient_id,
      merged_patient_id: input.duplicate_patient_id,
      referrals_reassigned: reassigned,
    };
  });
}
