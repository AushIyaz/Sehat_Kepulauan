import type { AuthContext } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { db } from "../db/knex.js";
import { writeAudit } from "../modules/audit/audit.service.js";

/**
 * Isolasi data per faskes:
 * - PUSKESMAS: rujukan/pasien yang berasal dari faskesnya.
 * - RS: rujukan/pasien yang ditujukan ke faskesnya.
 * - DINKES: lintas faskes untuk audit terotorisasi (selalu dicatat).
 * - TRANSPORT: tidak pernah boleh (ditolak route klinis).
 */

export function requireFacility(auth: AuthContext): string {
  if (!auth.facilityId) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Akun ini tidak terhubung ke fasilitas kesehatan.",
    );
  }
  return auth.facilityId;
}

/** 403 netral + audit wajib, tanpa detail pasien/faskes di body. */
export async function denyFacilityAccess(
  auth: AuthContext,
  resourceType: "PATIENT" | "REFERRAL" | "FOLLOW_UP",
  entityId: string | null,
  path: string,
): Promise<never> {
  await writeAudit({
    actorUserId: auth.userId,
    actorRole: auth.role,
    action: "RBAC_FORBIDDEN",
    entityType: resourceType,
    entityId,
    metadata: { path, reason: "facility_scope" },
  }).catch(() => undefined);
  throw new ApiError(403, "FORBIDDEN", "Anda tidak berhak mengakses data ini.");
}

/** Pasien boleh diakses bila berasal dari faskes itu atau terlibat rujukan. */
export async function canAccessPatient(
  auth: AuthContext,
  patientId: string,
): Promise<boolean> {
  if (auth.role === "DINKES") return true;
  if (!auth.facilityId) return false;
  const patient = await db("patients")
    .where({ id: patientId })
    .select("origin_facility_id")
    .first();
  if (!patient) return false;
  if (patient.origin_facility_id === auth.facilityId) return true;
  const referral = await db("referrals")
    .where({ patient_id: patientId })
    .andWhere((builder) => {
      if (auth.role === "RS") builder.where("to_facility_id", auth.facilityId);
      else builder.where("from_facility_id", auth.facilityId);
    })
    .first("id");
  return Boolean(referral);
}
