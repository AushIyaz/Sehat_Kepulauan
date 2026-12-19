import { randomBytes } from "node:crypto";
import {
  MINIMUM_DATASET,
  checkMinimumDataset,
  type CreateReferralInput,
  type ReferralCounts,
  type ReferralDetail,
  type ReferralListQuery,
  type ReferralOperationsEntry,
  type ReferralStatusUpdateInput,
  type ReferralSummary,
  type SupplementReferralInput,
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
import { findPatientRow } from "../patients/patients.repository.js";
import {
  findFacilityByCode,
  findReferralById,
  insertReferral,
  insertStatusHistory,
  listHistoryForReferrals,
  listOperationsRows,
  listReferralRows,
  listStatusHistory,
  lockReferral,
  priorityOf,
  updateReferral,
  countPerluDilengkapi,
  countReferralsByStatus,
  type ReferralHistoryRow,
  type ReferralRow,
} from "./referrals.repository.js";
import { listSummariesForReferrals } from "../clinicalSummaries/clinicalSummaries.repository.js";
import { toClinicalSummary } from "../clinicalSummaries/clinicalSummaries.service.js";
import { listFollowUpsForReferral } from "../followUps/followUps.repository.js";
import { toFollowUp } from "../followUps/followUps.service.js";

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function parseMissing(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Kelengkapan terhadap 12 elemen minimum mode normal. */
export function completenessOf(payload: Record<string, unknown>): {
  missing: string[];
  pct: number;
} {
  const missing = checkMinimumDataset(payload, "RUTIN").map((issue) => issue.kode);
  const pct = Math.round(
    ((MINIMUM_DATASET.length - missing.length) / MINIMUM_DATASET.length) * 100,
  );
  return { missing, pct: Math.max(0, Math.min(100, pct)) };
}

function toSummary(row: ReferralRow): ReferralSummary {
  return {
    id: row.id,
    referral_code: row.referral_code,
    patient_id: row.patient_id,
    from_facility_code: row.from_facility_code,
    to_facility_code: row.to_facility_code,
    status: row.status as ReferralSummary["status"],
    urgency: row.urgency as ReferralSummary["urgency"],
    is_emergency_override: row.is_emergency_override,
    weather_code: row.weather_code as ReferralSummary["weather_code"],
    chief_complaint: row.chief_complaint,
    working_diagnosis: row.working_diagnosis,
    icd10_code: row.icd10_code,
    clinical_completeness_pct: row.clinical_completeness_pct,
    missing_fields_count: parseMissing(row.missing_fields_pending_json).length,
    decision_at_device: toIso(row.decision_at_device) as string,
    received_at_server: toIso(row.received_at_server),
  };
}

function toHistory(row: ReferralHistoryRow) {
  return {
    id: row.id,
    from_status: row.from_status as ReferralDetail["status_history"][number]["from_status"],
    to_status: row.to_status as ReferralDetail["status_history"][number]["to_status"],
    actor_role: row.actor_role as ReferralDetail["status_history"][number]["actor_role"],
    note: row.note,
    received_at_server: toIso(row.received_at_server) as string,
  };
}

function toDetail(
  row: ReferralRow,
  history: ReferralHistoryRow[] = [],
  summaries: Parameters<typeof toClinicalSummary>[0][] = [],
  followUps: Parameters<typeof toFollowUp>[0][] = [],
): ReferralDetail {
  return {
    ...toSummary(row),
    from_facility_id: row.from_facility_id,
    to_facility_id: row.to_facility_id,
    age_years: row.age_years,
    sex: row.sex,
    vital_signs: row.vital_signs,
    treatments_given: row.treatments_given,
    referral_reason: row.referral_reason,
    clinical_notes: row.clinical_notes,
    missing_fields_pending: parseMissing(row.missing_fields_pending_json),
    clinical_completeness_pct: row.clinical_completeness_pct,
    rejection_reason_code:
      row.rejection_reason_code as ReferralDetail["rejection_reason_code"],
    rejection_alternative: row.rejection_alternative,
    rejection_note: row.rejection_note,
    confirmed_at: toIso(row.confirmed_at),
    arrived_at: toIso(row.arrived_at),
    served_at: toIso(row.served_at),
    wait_time_minutes: row.wait_time_minutes,
    clinical_summaries: summaries.map(toClinicalSummary),
    follow_ups: followUps.map(toFollowUp),
    status_history: history.map(toHistory),
  };
}

async function detailOf(row: ReferralRow): Promise<ReferralDetail> {
  const [history, summaries, followUps] = await Promise.all([
    listStatusHistory(row.id),
    listSummariesForReferrals([row.id]),
    listFollowUpsForReferral(row.id),
  ]);
  return toDetail(row, history, summaries, followUps);
}

async function assertReferralScope(
  auth: AuthContext,
  row: ReferralRow,
): Promise<void> {
  if (auth.role === "DINKES") return;
  const scoped =
    auth.facilityId !== null &&
    ((auth.role === "PUSKESMAS" && row.from_facility_id === auth.facilityId) ||
      (auth.role === "RS" && row.to_facility_id === auth.facilityId));
  if (!scoped) {
    await denyFacilityAccess(
      auth,
      "REFERRAL",
      row.id,
      `/api/v1/referrals/${row.id}`,
    );
  }
}

interface ReferralCursorPayload {
  p: number;
  d: string;
  id: string;
}

function encodeReferralCursor(row: ReferralRow): string {
  const payload: ReferralCursorPayload = {
    p: priorityOf(row),
    d: toIso(row.decision_at_device) as string,
    id: row.id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeReferralCursor(cursor: string | undefined): {
  priority: number;
  decisionAt: string;
  id: string;
} | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as Partial<ReferralCursorPayload>;
    if (
      typeof parsed.p === "number" &&
      typeof parsed.d === "string" &&
      typeof parsed.id === "string"
    ) {
      return { priority: parsed.p, decisionAt: parsed.d, id: parsed.id };
    }
  } catch {
    // Kursor rusak: mulai halaman pertama.
  }
  return undefined;
}

export async function createReferral(
  input: CreateReferralInput,
  auth: AuthContext,
): Promise<ReferralDetail> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya PUSKESMAS yang dapat membuat rujukan.");
  }
  const facilityId = requireFacility(auth);
  const fromFacility = await findFacilityByCode(input.from_facility_code);
  if (!fromFacility) {
    throw new ApiError(404, "NOT_FOUND", "Fasilitas perujuk tidak ditemukan.");
  }
  if (fromFacility.id !== facilityId) {
    await denyFacilityAccess(auth, "REFERRAL", null, "/api/v1/referrals");
  }
  const toFacility = await findFacilityByCode(input.to_facility_code);
  if (!toFacility) {
    throw new ApiError(404, "NOT_FOUND", "Fasilitas tujuan tidak ditemukan.");
  }
  if (!toFacility.is_active || toFacility.facility_type !== "RS") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Fasilitas tujuan harus RS yang aktif.",
    );
  }

  const patient = await findPatientRow(input.patient_id);
  if (!patient) {
    throw new ApiError(404, "NOT_FOUND", "Pasien tidak ditemukan.");
  }
  if (patient.merged_into_id) {
    throw new ApiError(409, "CONFLICT", "Pasien sudah digabungkan ke rekam lain.");
  }
  if (!(await canAccessPatient(auth, input.patient_id))) {
    await denyFacilityAccess(auth, "PATIENT", input.patient_id, "/api/v1/referrals");
  }
  if (await findReferralById(input.referral_id)) {
    throw new ApiError(409, "CONFLICT", "Rujukan dengan ID ini sudah ada.");
  }

  // Demografi boleh diambil dari rekam pasien; kelengkapan dihitung dari
  // nilai yang BENAR-BENAR tersimpan agar daftar "menyusul" konsisten.
  const snapshotAge = input.age_years ?? patient.age_years;
  const snapshotSex = input.sex ?? patient.sex;
  const { missing, pct } = completenessOf({
    ...input,
    age_years: snapshotAge,
    sex: snapshotSex,
  } as unknown as Record<string, unknown>);
  if (!input.is_emergency_override && missing.length > 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Elemen data minimum belum lengkap.",
      { missing_fields: missing },
    );
  }

  const referralCode = `REF-${fromFacility.code}-${new Date()
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;

  const row = await db.transaction(async (trx) => {
    const inserted = await insertReferral(
      {
        id: input.referral_id,
        referral_code: referralCode,
        patient_id: input.patient_id,
        from_facility_id: fromFacility.id,
        to_facility_id: toFacility.id,
        status: "SENT",
        urgency: input.urgency,
        weather_code: input.weather_code,
        age_years: snapshotAge,
        sex: snapshotSex,
        chief_complaint: input.chief_complaint ?? null,
        working_diagnosis: input.working_diagnosis ?? null,
        icd10_code: input.icd10_code ?? null,
        vital_signs: input.vital_signs ?? null,
        treatments_given: input.treatments_given ?? null,
        referral_reason: input.referral_reason ?? null,
        is_emergency_override: input.is_emergency_override,
        missing_fields_pending_json: JSON.stringify(missing),
        clinical_completeness_pct: pct,
        decision_at_device: new Date(input.decision_at_device),
        received_at_server: new Date(),
        created_by_user_id: auth.userId,
      },
      trx,
    );
    await insertStatusHistory(
      {
        referralId: inserted.id,
        fromStatus: null,
        toStatus: "SENT",
        actorUserId: auth.userId,
        actorRole: auth.role,
        note: input.is_emergency_override ? "F4 kirim dulu, data menyusul" : null,
        decisionAtDevice: new Date(input.decision_at_device),
      },
      trx,
    );
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "REFERRAL_CREATED",
        entityType: "REFERRAL",
        entityId: inserted.id,
        metadata: {
          referral_code: referralCode,
          is_emergency_override: input.is_emergency_override,
          missing_fields_count: missing.length,
        },
      },
      trx,
    );
    return inserted;
  });

  return detailOf(row);
}

export async function listReferrals(
  query: ReferralListQuery,
  auth: AuthContext,
): Promise<{
  data: ReferralSummary[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  if (auth.role === "TRANSPORT") {
    throw new ApiError(403, "FORBIDDEN", "Transport tidak berhak mengakses data rujukan klinis.");
  }
  if (auth.role !== "DINKES" && !auth.facilityId) {
    throw new ApiError(403, "FORBIDDEN", "Akun tidak terhubung ke fasilitas.");
  }
  const decoded = decodeReferralCursor(query.cursor);
  const rows = await listReferralRows(
    { role: auth.role, facilityId: auth.facilityId },
    {
      status: query.status,
      urgency: query.urgency,
      ...(decoded ? { cursor: decoded } : {}),
      limit: query.limit,
    },
  );
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map(toSummary),
    pagination: {
      nextCursor: hasMore && last ? encodeReferralCursor(last) : null,
      hasMore,
      limit: query.limit,
    },
  };
}

export async function getReferral(
  id: string,
  auth: AuthContext,
): Promise<ReferralDetail> {
  if (auth.role === "TRANSPORT") {
    throw new ApiError(403, "FORBIDDEN", "Transport tidak berhak mengakses data klinis.");
  }
  const row = await findReferralById(id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(auth, row);
  return detailOf(row);
}

function assertTransition(role: AuthContext["role"], from: string, to: string): void {
  if (to === "CANCELLED") {
    if (role !== "PUSKESMAS") {
      throw new ApiError(403, "FORBIDDEN", "Hanya PUSKESMAS yang dapat membatalkan rujukan.");
    }
    if (!["SENT", "CONFIRMED", "IN_TRANSIT"].includes(from)) {
      throw new ApiError(
        409,
        "CONFLICT",
        `Rujukan berstatus ${from} tidak dapat dibatalkan lagi.`,
      );
    }
    return;
  }
  if (role !== "RS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya RS tujuan yang dapat memperbarui status ini.");
  }
  if (from === "SENT" && (to === "CONFIRMED" || to === "REJECTED")) return;
  const forward: Record<string, string | undefined> = {
    CONFIRMED: "IN_TRANSIT",
    IN_TRANSIT: "ARRIVED",
    ARRIVED: "SERVED",
  };
  if (forward[from] === to) return;
  throw new ApiError(
    409,
    "CONFLICT",
    `Transisi status ${from} -> ${to} tidak diizinkan (alur monotonik).`,
  );
}

function computeWaitMinutes(row: ReferralRow, servedAt: Date): number {
  const decision = new Date(row.decision_at_device).getTime();
  const received = row.received_at_server
    ? new Date(row.received_at_server).getTime()
    : null;
  // Jam perangkat bisa meleset: pakai received_at_server bila decision > served.
  const base =
    decision <= servedAt.getTime() ? decision : (received ?? servedAt.getTime());
  return Math.max(0, Math.round((servedAt.getTime() - base) / 60000));
}

export async function updateReferralStatus(
  id: string,
  input: ReferralStatusUpdateInput,
  auth: AuthContext,
): Promise<ReferralDetail> {
  if (auth.role !== "RS" && auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Peran tidak berhak mengubah status rujukan.");
  }
  const pre = await findReferralById(id);
  if (!pre) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(auth, pre);

  const row = await db.transaction(async (trx) => {
    const locked = await lockReferral(trx, id);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");

    assertTransition(auth.role, locked.status, input.status);

    if (input.status === "REJECTED") {
      if (locked.is_emergency_override || locked.urgency === "GAWAT_DARURAT") {
        throw new ApiError(
          422,
          "UNPROCESSABLE_ENTITY",
          "Rujukan gawat darurat tidak boleh ditolak (BR-03/US-RS-04).",
          { reason: "EMERGENCY_OVERRIDE_ACTIVE" },
        );
      }
      if (!input.rejection_reason_code || !input.rejection_alternative) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Penolakan wajib kode alasan dan alternatif tindakan.",
        );
      }
    }

    const now = new Date();
    const patch: Record<string, unknown> = { status: input.status };
    if (input.status === "CONFIRMED") patch.confirmed_at = now;
    if (input.status === "ARRIVED") patch.arrived_at = now;
    if (input.status === "REJECTED") {
      patch.rejected_at = now;
      patch.rejection_reason_code = input.rejection_reason_code;
      patch.rejection_alternative = input.rejection_alternative;
      patch.rejection_note = input.rejection_note ?? null;
    }
    if (input.status === "SERVED") {
      patch.served_at = now;
      patch.wait_time_minutes = computeWaitMinutes(locked, now);
    }
    await updateReferral(id, patch, trx);
    await insertStatusHistory(
      {
        referralId: id,
        fromStatus: locked.status,
        toStatus: input.status,
        actorUserId: auth.userId,
        actorRole: auth.role,
        note:
          input.status === "REJECTED"
            ? `Ditolak: ${input.rejection_reason_code ?? ""}`
            : null,
        decisionAtDevice: new Date(input.decision_at_device),
      },
      trx,
    );
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action:
          input.status === "REJECTED"
            ? "REFERRAL_REJECTED"
            : "REFERRAL_STATUS_CHANGED",
        entityType: "REFERRAL",
        entityId: id,
        metadata:
          input.status === "REJECTED"
            ? {
                from_status: locked.status,
                to_status: input.status,
                reason_code: input.rejection_reason_code,
                has_alternative: true,
              }
            : { from_status: locked.status, to_status: input.status },
      },
      trx,
    );
    return (await findReferralById(id, trx)) as ReferralRow;
  });

  return detailOf(row);
}

const SUPPLEMENT_FIELDS = [
  "age_years",
  "sex",
  "chief_complaint",
  "working_diagnosis",
  "icd10_code",
  "vital_signs",
  "treatments_given",
  "referral_reason",
] as const;

export async function supplementReferral(
  id: string,
  input: SupplementReferralInput,
  auth: AuthContext,
): Promise<ReferralDetail> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya PUSKESMAS perujuk yang dapat melengkapi data.");
  }
  const pre = await findReferralById(id);
  if (!pre) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  await assertReferralScope(auth, pre);

  const row = await db.transaction(async (trx) => {
    const locked = await lockReferral(trx, id);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");

    const patch: Record<string, unknown> = {};
    const conflicts: string[] = [];
    for (const field of SUPPLEMENT_FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      const current = locked[field as keyof ReferralRow];
      if (current !== null && current !== "") {
        conflicts.push(field);
        continue;
      }
      patch[field] = value;
    }
    if (conflicts.length > 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Supplement tidak boleh menimpa data yang sudah terisi.",
        { fields_already_filled: conflicts },
      );
    }
    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, "VALIDATION_ERROR", "Tidak ada field kosong yang diisi.");
    }

    // `referral_id` adalah nama field kontrak 12-elemen; kolom DB bernama id.
    const merged = { ...locked, referral_id: locked.id, ...patch } as ReferralRow;
    const { missing, pct } = completenessOf(
      merged as unknown as Record<string, unknown>,
    );
    patch.missing_fields_pending_json = JSON.stringify(missing);
    patch.clinical_completeness_pct = pct;

    await updateReferral(id, patch, trx);
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "REFERRAL_SUPPLEMENTED",
        entityType: "REFERRAL",
        entityId: id,
        metadata: {
          fields_filled: Object.keys(patch).filter(
            (key) => key !== "missing_fields_pending_json" && key !== "clinical_completeness_pct",
          ),
          clinical_completeness_pct: pct,
          // BR-05: cap waktu keputusan perangkat terpisah dari
          // received_at_server milik baris audit ini.
          decision_at_device: input.decision_at_device,
        },
      },
      trx,
    );
    return (await findReferralById(id, trx)) as ReferralRow;
  });

  return detailOf(row);
}

function encodeOperationsCursor(row: ReferralRow): string {
  return Buffer.from(
    JSON.stringify({ u: toIso(row.updated_at), id: row.id }),
    "utf8",
  ).toString("base64url");
}

function decodeOperationsCursor(
  cursor: string | undefined,
): { updatedAt: string; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { u?: unknown; id?: unknown };
    if (typeof parsed.u === "string" && typeof parsed.id === "string") {
      return { updatedAt: parsed.u, id: parsed.id };
    }
  } catch {
    // kursor rusak -> halaman pertama
  }
  return undefined;
}

/** OperationsScreen RS: log penolakan + riwayat status faskes sendiri. */
export async function listOperations(
  query: { cursor?: string | undefined; limit: number },
  auth: AuthContext,
): Promise<{
  data: ReferralOperationsEntry[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  if (auth.role !== "RS") {
    throw new ApiError(403, "FORBIDDEN", "Operations hanya untuk RS.");
  }
  const facilityId = requireFacility(auth);
  const rows = await listOperationsRows(
    facilityId,
    decodeOperationsCursor(query.cursor),
    query.limit,
  );
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const events = await listHistoryForReferrals(page.map((row) => row.id));
  const eventsByReferral = new Map<string, ReferralHistoryRow[]>();
  for (const event of events) {
    const list = eventsByReferral.get(event.referral_id) ?? [];
    list.push(event);
    eventsByReferral.set(event.referral_id, list);
  }
  const last = page[page.length - 1];
  return {
    data: page.map((row) => {
      const history = eventsByReferral.get(row.id) ?? [];
      const lastEvent = history[history.length - 1];
      return {
        referral_id: row.id,
        referral_code: row.referral_code,
        status: row.status as ReferralOperationsEntry["status"],
        urgency: row.urgency as ReferralOperationsEntry["urgency"],
        is_emergency_override: row.is_emergency_override,
        rejection_reason_code:
          row.rejection_reason_code as ReferralOperationsEntry["rejection_reason_code"],
        rejection_alternative: row.rejection_alternative,
        rejection_note: row.rejection_note,
        decision_at_device: toIso(row.decision_at_device) as string,
        received_at_server: toIso(row.received_at_server),
        last_event_at:
          toIso(lastEvent?.received_at_server ?? row.updated_at) as string,
        events: history.map(toHistory),
      };
    }),
    pagination: {
      nextCursor: hasMore && last ? encodeOperationsCursor(last) : null,
      hasMore,
      limit: query.limit,
    },
  };
}

/** Ringkasan beranda PUSKESMAS. */
export async function getReferralSummary(
  auth: AuthContext,
): Promise<ReferralCounts> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Ringkasan hanya untuk PUSKESMAS.");
  }
  const facilityId = requireFacility(auth);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const counts = await countReferralsByStatus(facilityId, start);
  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const row of counts) {
    const count = Number(row.count);
    byStatus[row.status] = count;
    total += count;
  }
  return {
    today_total: total,
    perlu_dilengkapi: await countPerluDilengkapi(facilityId),
    by_status: byStatus,
  };
}
