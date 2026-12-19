import {
  clinicalSummaryStructuredSchema,
  type ClinicalSummary,
  type ClinicalSummaryPrefill,
  type UpsertClinicalSummaryInput,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import { denyFacilityAccess } from "../../lib/facilityAccess.js";
import { findPatientRow } from "../patients/patients.repository.js";
import {
  lockReferral,
  findReferralById,
  type ReferralRow,
} from "../referrals/referrals.repository.js";
import {
  findSummaryByReferral,
  icd10Exists,
  insertSummary,
  lockSummaryByReferral,
  updateSummary,
  type ClinicalSummaryRow,
} from "./clinicalSummaries.repository.js";

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function structuredOf(
  raw: unknown,
): ClinicalSummary["structured"] {
  if (raw === null || raw === undefined) return null;
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = clinicalSummaryStructuredSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function toClinicalSummary(row: ClinicalSummaryRow): ClinicalSummary {
  return {
    id: row.id,
    referral_id: row.referral_id,
    author_user_id: row.author_user_id,
    summary: row.summary,
    icd10_code: row.icd10_code,
    structured: structuredOf(row.structured_json),
    version: row.version,
    decision_at_device: toIso(row.decision_at_device) as string,
    received_at_server: toIso(row.received_at_server),
    created_at: toIso(row.created_at) as string,
    updated_at: toIso(row.updated_at) as string,
  };
}

async function assertReferralScope(
  auth: AuthContext,
  row: ReferralRow,
  path: string,
): Promise<void> {
  if (auth.role === "DINKES") return;
  const scoped =
    auth.facilityId !== null &&
    ((auth.role === "RS" && row.to_facility_id === auth.facilityId) ||
      (auth.role === "PUSKESMAS" && row.from_facility_id === auth.facilityId));
  if (!scoped) {
    await denyFacilityAccess(auth, "REFERRAL", row.id, path);
  }
}

export async function getClinicalSummary(
  referralId: string,
  auth: AuthContext,
): Promise<ClinicalSummary | null> {
  const referral = await findReferralById(referralId);
  if (!referral) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(
    auth,
    referral,
    `/api/v1/referrals/${referralId}/clinical-summary`,
  );
  const row = await findSummaryByReferral(referralId);
  return row ? toClinicalSummary(row) : null;
}

/** Prefill otomatis dari rujukan + demografi pasien; tanpa gawai pasien (BR-06). */
export async function getClinicalSummaryPrefill(
  referralId: string,
  auth: AuthContext,
): Promise<ClinicalSummaryPrefill> {
  if (auth.role !== "RS") {
    throw new ApiError(403, "FORBIDDEN", "Prefill hanya untuk RS tujuan.");
  }
  const referral = await findReferralById(referralId);
  if (!referral) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(
    auth,
    referral,
    `/api/v1/referrals/${referralId}/clinical-summary/prefill`,
  );
  const patient = await findPatientRow(referral.patient_id);

  const structured = {
    ...(referral.chief_complaint
      ? { chief_complaint: referral.chief_complaint }
      : {}),
    ...(referral.working_diagnosis
      ? { working_diagnosis: referral.working_diagnosis }
      : {}),
    ...(referral.vital_signs ? { vital_signs: referral.vital_signs } : {}),
    ...(referral.treatments_given
      ? { treatments_given: referral.treatments_given }
      : {}),
  };
  const parts = [
    patient?.age_years != null || patient?.sex
      ? `Demografi: ${patient?.age_years ?? "?"} tahun, ${patient?.sex ?? "?"}.`
      : null,
    referral.chief_complaint ? `Keluhan utama: ${referral.chief_complaint}.` : null,
    referral.working_diagnosis
      ? `Diagnosis kerja: ${referral.working_diagnosis}.`
      : null,
    referral.icd10_code ? `ICD-10: ${referral.icd10_code}.` : null,
    referral.vital_signs ? `Tanda vital: ${referral.vital_signs}.` : null,
    referral.treatments_given
      ? `Tindakan awal: ${referral.treatments_given}.`
      : null,
    referral.referral_reason ? `Alasan rujukan: ${referral.referral_reason}.` : null,
  ].filter((part): part is string => part !== null);

  return {
    summary: parts.join("\n"),
    icd10_code: referral.icd10_code,
    structured,
    sources: [
      "referral_12_elements",
      ...(patient ? ["patient_demography"] : []),
    ],
    prefill_at: new Date().toISOString(),
  };
}

export async function upsertClinicalSummary(
  referralId: string,
  input: UpsertClinicalSummaryInput,
  auth: AuthContext,
): Promise<ClinicalSummary> {
  if (auth.role !== "RS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya RS tujuan yang dapat menyimpan ringkasan klinis.");
  }
  const referral = await findReferralById(referralId);
  if (!referral) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(
    auth,
    referral,
    `/api/v1/referrals/${referralId}/clinical-summary`,
  );
  if (input.icd10_code && !(await icd10Exists(input.icd10_code))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Kode ICD-10 tidak ada di master.");
  }

  return db.transaction(async (trx) => {
    const locked = await lockReferral(trx, referralId);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
    const existing = await lockSummaryByReferral(trx, referralId);
    if (
      existing &&
      input.base_version !== undefined &&
      input.base_version !== existing.version
    ) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Ringkasan klinis telah diubah perangkat lain. Muat ulang sebelum menyimpan.",
        { current_version: existing.version },
      );
    }

    const common = {
      summary: input.summary,
      icd10_code: input.icd10_code ?? existing?.icd10_code ?? null,
      structured_json: input.structured
        ? JSON.stringify(input.structured)
        : (existing?.structured_json ?? null),
      decision_at_device: new Date(input.decision_at_device),
      received_at_server: new Date(),
      updated_by_user_id: auth.userId,
    };

    let saved: ClinicalSummaryRow;
    if (existing) {
      await updateSummary(
        existing.id,
        { ...common, version: existing.version + 1 },
        trx,
      );
      saved = (await findSummaryByReferral(referralId, trx)) as ClinicalSummaryRow;
    } else {
      saved = await insertSummary(
        {
          referral_id: referralId,
          author_user_id: auth.userId,
          version: 1,
          ...common,
        },
        trx,
      );
    }

    // Kursor sync/pull berbasis referrals.updated_at harus melihat perubahan.
    await trx("referrals")
      .where({ id: referralId })
      .update({ updated_at: new Date() });

    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: existing
          ? "CLINICAL_SUMMARY_UPDATED"
          : "CLINICAL_SUMMARY_CREATED",
        entityType: "REFERRAL",
        entityId: referralId,
        metadata: {
          summary_id: saved.id,
          version: saved.version,
          has_icd10: Boolean(saved.icd10_code),
          has_structured: Boolean(saved.structured_json),
        },
      },
      trx,
    );
    return toClinicalSummary(saved);
  });
}
