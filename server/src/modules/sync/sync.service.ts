import {
  MAX_PAYLOAD_BYTES,
  createFollowUpSchema,
  createPatientSchema,
  createReferralSchema,
  mergePatientSchema,
  referralStatusUpdateSchema,
  supplementReferralSchema,
  syncPullQuerySchema,
  syncPushRequestSchema,
  updateFollowUpSchema,
  upsertClinicalSummarySchema,
  type SyncPullItem,
  type SyncPushItem,
  type SyncPushResult,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import { sha256Hex } from "../auth/crypto.js";
import { createPatient, mergePatients } from "../patients/patients.service.js";
import { findPatientRow } from "../patients/patients.repository.js";
import {
  createReferral,
  supplementReferral,
  updateReferralStatus,
} from "../referrals/referrals.service.js";
import { findReferralById } from "../referrals/referrals.repository.js";
import {
  toClinicalSummary,
  upsertClinicalSummary,
} from "../clinicalSummaries/clinicalSummaries.service.js";
import { listSummariesForReferrals } from "../clinicalSummaries/clinicalSummaries.repository.js";
import {
  completeFollowUp,
  createFollowUp,
  toFollowUp,
} from "../followUps/followUps.service.js";
import { listFollowUpsForReferrals } from "../followUps/followUps.repository.js";
import {
  listConflictRows,
  listPullRows,
  type SyncPullCursor,
} from "./sync.repository.js";

/**
 * F7 inti: batch push store-and-forward + pull inkremental.
 *
 * - Item diproses berurutan sesuai ketergantungan (patient -> referral ->
 *   supplement/status) dan memakai service domain yang sudah bertransaksi
 *   + row lock.
 * - Idempotensi per item memakai `idempotency_keys` dengan endpoint sintetis
 *   `sync:item:<ENTITY>:<OP>` dan key dari antrean klien.
 * - Konflik state (409/422) TIDAK menimpa data; dicatat di `sync_conflicts`
 *   dengan payload tersanitasi (tanpa NIK/kontak/token).
 */

const ITEM_ENDPOINT_PREFIX = "sync:item";

const OPERATION_ORDER: Record<string, number> = {
  "PATIENT:CREATE": 0,
  "REFERRAL:CREATE": 1,
  "CLINICAL_SUMMARY:CREATE": 2,
  "CLINICAL_SUMMARY:UPDATE": 2,
  "FOLLOW_UP:CREATE": 3,
  "REFERRAL:SUPPLEMENT": 4,
  "REFERRAL:UPDATE_STATUS": 5,
  "FOLLOW_UP:UPDATE": 6,
  "PATIENT:MERGE": 7,
  "TRANSPORT_UPDATE:CREATE": 8,
};

/** RBAC per item: sync memanggil service domain langsung, jadi dicek di sini. */
const OPERATION_ROLES: Record<string, readonly AuthContext["role"][]> = {
  "PATIENT:CREATE": ["PUSKESMAS", "RS"],
  "REFERRAL:CREATE": ["PUSKESMAS"],
  "REFERRAL:SUPPLEMENT": ["PUSKESMAS"],
  "REFERRAL:UPDATE_STATUS": ["RS", "PUSKESMAS"],
  "PATIENT:MERGE": ["DINKES"],
  "CLINICAL_SUMMARY:CREATE": ["RS"],
  "CLINICAL_SUMMARY:UPDATE": ["RS"],
  "FOLLOW_UP:CREATE": ["RS"],
  "FOLLOW_UP:UPDATE": ["PUSKESMAS"],
  "TRANSPORT_UPDATE:CREATE": ["TRANSPORT"],
};

const SENSITIVE_SYNC_KEY =
  /(password|passwd|pwd|token|secret|otp|authorization|cookie|recovery|totp|nik|contact|kontak|phone|telepon|email|alamat|address|full_?name|nama|birth|lahir|summary|instruction|medication|note|structured|diagnosis|complaint|vital|treatment)/i;

/** Sanitasi payload sebelum masuk `sync_conflicts` (tanpa PII/rahasia). */
export function sanitizeSyncPayload(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((entry) => sanitizeSyncPayload(entry, depth + 1));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_SYNC_KEY.test(key)
        ? "[REDACTED]"
        : sanitizeSyncPayload(entry, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 300) return `${value.slice(0, 300)}…`;
  return value;
}

interface ItemResultContext {
  index: number;
  item: SyncPushItem;
}

function baseResult(item: SyncPushItem): SyncPushResult {
  return {
    client_mutation_id: item.client_mutation_id,
    entity_id: item.entity_id,
    accepted: false,
    server_status: null,
    received_at_server: null,
    conflict_type: null,
    message: null,
  };
}

async function recordConflict(
  item: SyncPushItem,
  conflictType: SyncPushResult["conflict_type"],
  message: string,
  serverStatus: string | null,
): Promise<void> {
  await db("sync_conflicts")
    .insert({
      referral_id: item.entity_type === "REFERRAL" ? item.entity_id : null,
      entity_id: item.entity_id,
      entity_type: item.entity_type,
      conflict_type: conflictType ?? "VERSION_MISMATCH",
      client_payload: JSON.stringify(sanitizeSyncPayload(item.payload)),
      server_payload: JSON.stringify(
        sanitizeSyncPayload({ status: serverStatus, message }),
      ),
      resolution_status: "TERBUKA",
      decision_at_device: new Date(item.decision_at_device),
      received_at_server: new Date(),
      client_mutation_key: item.idempotency_key,
    })
    .onConflict("client_mutation_key")
    .ignore();
}

async function currentReferralStatus(id: string): Promise<string | null> {
  const row = await findReferralById(id);
  return row?.status ?? null;
}

async function conflictFromError(
  error: ApiError,
  item: SyncPushItem,
  preferredType: SyncPushResult["conflict_type"],
): Promise<SyncPushResult> {
  const status =
    item.entity_type === "REFERRAL" ? await currentReferralStatus(item.entity_id) : null;
  await recordConflict(item, preferredType, error.message, status);
  return {
    ...baseResult(item),
    server_status: status as SyncPushResult["server_status"],
    conflict_type: preferredType,
    message: error.message,
  };
}

async function processItem(
  item: SyncPushItem,
  auth: AuthContext,
): Promise<SyncPushResult> {
  const allowedRoles =
    OPERATION_ROLES[`${item.entity_type}:${item.operation}`] ?? [];
  if (!allowedRoles.includes(auth.role)) {
    return {
      ...baseResult(item),
      message: "Peran tidak berhak untuk mutasi ini.",
    };
  }

  const endpoint = `${ITEM_ENDPOINT_PREFIX}:${item.entity_type}:${item.operation}`;
  const requestHash = sha256Hex(
    JSON.stringify({
      entity_id: item.entity_id,
      operation: item.operation,
      decision_at_device: item.decision_at_device,
    }),
  );

  // Idempotensi per item (di luar idempotensi batch).
  let rowId: string | null = null;
  try {
    const [inserted] = await db("idempotency_keys")
      .insert({
        key: item.idempotency_key,
        user_id: auth.userId,
        endpoint,
        request_hash: requestHash,
      })
      .returning("id");
    rowId = (inserted as { id: string }).id;
  } catch (error) {
    if ((error as { code?: string }).code !== "23505") throw error;
    const existing = await db("idempotency_keys")
      .where({ key: item.idempotency_key, endpoint })
      .first();
    if (existing?.response_body) {
      return existing.response_body as SyncPushResult;
    }
    return {
      ...baseResult(item),
      message: "Mutasi ini sedang diproses; coba lagi sebentar.",
    };
  }

  const finish = async (result: SyncPushResult): Promise<SyncPushResult> => {
    if (rowId) {
      await db("idempotency_keys")
        .where({ id: rowId })
        .update({ response_status: 200, response_body: result });
    }
    return result;
  };

  try {
    if (item.entity_type === "TRANSPORT_UPDATE") {
      return await finish({
        ...baseResult(item),
        message: "Pembaruan transport belum didukung lewat sync push.",
      });
    }

    if (item.entity_type === "PATIENT" && item.operation === "CREATE") {
      const parsed = createPatientSchema.safeParse({
        ...item.payload,
        patient_id: item.entity_id,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: `Payload pasien tidak valid: ${parsed.error.issues[0]?.path.join(".") ?? ""} ${parsed.error.issues[0]?.message ?? ""}`.trim(),
        });
      }
      const existing = await findPatientRow(item.entity_id);
      if (existing) {
        return await finish({
          ...baseResult(item),
          accepted: true,
          message: "Pasien sudah tersinkronisasi sebelumnya.",
        });
      }
      const patient = await createPatient(parsed.data, auth);
      return await finish({
        ...baseResult(item),
        accepted: true,
        received_at_server: new Date().toISOString(),
        message: `Pasien ${patient.synthetic_code} tersinkronisasi.`,
      });
    }

    if (item.entity_type === "PATIENT" && item.operation === "MERGE") {
      const parsed = mergePatientSchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload merge pasien tidak valid.",
        });
      }
      try {
        const merged = await mergePatients(parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          received_at_server: new Date().toISOString(),
          message: `Pasien digabung; ${merged.referrals_reassigned} rujukan dipindah.`,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "DUPLICATE_IDENTITY"),
          );
        }
        throw error;
      }
    }

    if (item.entity_type === "REFERRAL" && item.operation === "CREATE") {
      const parsed = createReferralSchema.safeParse({
        ...item.payload,
        referral_id: item.entity_id,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: `Payload rujukan tidak valid: ${parsed.error.issues[0]?.message ?? ""}`,
        });
      }
      const existing = await findReferralById(item.entity_id);
      if (existing) {
        return await finish({
          ...baseResult(item),
          accepted: true,
          server_status: existing.status as SyncPushResult["server_status"],
          received_at_server: new Date().toISOString(),
          message: "Rujukan sudah tersinkronisasi sebelumnya.",
        });
      }
      try {
        const referral = await createReferral(parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          server_status: referral.status,
          received_at_server: referral.received_at_server,
          message: `Rujukan ${referral.referral_code} tersinkronisasi.`,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "DUPLICATE_IDENTITY"),
          );
        }
        throw error;
      }
    }

    if (item.entity_type === "REFERRAL" && item.operation === "SUPPLEMENT") {
      const parsed = supplementReferralSchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload supplement tidak valid.",
        });
      }
      try {
        const referral = await supplementReferral(item.entity_id, parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          server_status: referral.status,
          received_at_server: new Date().toISOString(),
          message: "Data susulan tersinkronisasi.",
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "FIELD_MISMATCH"),
          );
        }
        throw error;
      }
    }

    if (item.entity_type === "REFERRAL" && item.operation === "UPDATE_STATUS") {
      const parsed = referralStatusUpdateSchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload status tidak valid.",
        });
      }
      try {
        const referral = await updateReferralStatus(item.entity_id, parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          server_status: referral.status,
          received_at_server: new Date().toISOString(),
          message: `Status rujukan menjadi ${referral.status}.`,
        });
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 409 || error.status === 422)
        ) {
          return await finish(
            await conflictFromError(error, item, "STATUS_COLLISION"),
          );
        }
        throw error;
      }
    }

    if (
      item.entity_type === "CLINICAL_SUMMARY" &&
      (item.operation === "CREATE" || item.operation === "UPDATE")
    ) {
      const parsed = upsertClinicalSummarySchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload ringkasan klinis tidak valid.",
        });
      }
      try {
        const summary = await upsertClinicalSummary(
          item.entity_id,
          parsed.data,
          auth,
        );
        const referral = await findReferralById(item.entity_id);
        return await finish({
          ...baseResult(item),
          accepted: true,
          server_status: (referral?.status ?? null) as SyncPushResult["server_status"],
          received_at_server: summary.received_at_server,
          message: `Ringkasan klinis versi ${summary.version} tersimpan.`,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "VERSION_MISMATCH"),
          );
        }
        throw error;
      }
    }

    if (item.entity_type === "FOLLOW_UP" && item.operation === "CREATE") {
      const parsed = createFollowUpSchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload rujuk balik tidak valid.",
        });
      }
      try {
        const followUp = await createFollowUp(item.entity_id, parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          received_at_server: followUp.received_at_server,
          message: `Tindak lanjut dibuat; jatuh tempo ${followUp.due_at}.`,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "STATUS_COLLISION"),
          );
        }
        throw error;
      }
    }

    if (item.entity_type === "FOLLOW_UP" && item.operation === "UPDATE") {
      const parsed = updateFollowUpSchema.safeParse({
        ...item.payload,
        decision_at_device: item.decision_at_device,
      });
      if (!parsed.success) {
        return await finish({
          ...baseResult(item),
          message: "Payload penyelesaian tindak lanjut tidak valid.",
        });
      }
      try {
        const followUp = await completeFollowUp(item.entity_id, parsed.data, auth);
        return await finish({
          ...baseResult(item),
          accepted: true,
          received_at_server: followUp.completed_at,
          message: `Tindak lanjut ditandai ${followUp.status}.`,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return await finish(
            await conflictFromError(error, item, "STATUS_COLLISION"),
          );
        }
        throw error;
      }
    }

    return await finish({
      ...baseResult(item),
      message: "Kombinasi entity/operation belum didukung.",
    });
  } catch (error) {
    // Kesalahan tak terduga: hapus penanda agar item bisa dicoba ulang.
    if (rowId) await db("idempotency_keys").where({ id: rowId }).delete();
    if (error instanceof ApiError) {
      return {
        ...baseResult(item),
        message: error.message,
      };
    }
    return {
      ...baseResult(item),
      message: "Gagal memproses item sinkronisasi.",
    };
  }
}

export interface SyncPushOutcome {
  accepted_count: number;
  conflict_count: number;
  results: SyncPushResult[];
  server_time: string;
}

export async function receivePush(
  body: unknown,
  auth: AuthContext,
): Promise<SyncPushOutcome> {
  const input = syncPushRequestSchema.parse(body);
  const ordered: ItemResultContext[] = input.items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const rankA = OPERATION_ORDER[`${a.item.entity_type}:${a.item.operation}`] ?? 99;
      const rankB = OPERATION_ORDER[`${b.item.entity_type}:${b.item.operation}`] ?? 99;
      return rankA === rankB ? a.index - b.index : rankA - rankB;
    });

  const results = new Array<SyncPushResult | undefined>(input.items.length);
  for (const entry of ordered) {
    results[entry.index] = await processItem(entry.item, auth);
  }
  const finalResults = results.map(
    (result, index) => result ?? baseResult(input.items[index] as SyncPushItem),
  );
  const acceptedCount = finalResults.filter((r) => r.accepted).length;
  const conflictCount = finalResults.filter((r) => r.conflict_type !== null).length;

  await writeAudit({
    actorUserId: auth.userId,
    actorRole: auth.role,
    action: "SYNC_PUSH",
    entityType: "SYNC",
    entityId: null,
    metadata: {
      items: finalResults.length,
      accepted: acceptedCount,
      conflicts: conflictCount,
      rejected: finalResults.length - acceptedCount - conflictCount,
    },
  });

  return {
    accepted_count: acceptedCount,
    conflict_count: conflictCount,
    results: finalResults,
    server_time: new Date().toISOString(),
  };
}

function encodePullCursor(row: { cursor_updated_at: string; id: string }): string {
  return Buffer.from(
    JSON.stringify({ u: row.cursor_updated_at, id: row.id }),
    "utf8",
  ).toString("base64url");
}

function decodePullCursor(cursor: string | undefined): SyncPullCursor | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { u?: unknown; id?: unknown };
    if (typeof parsed.u === "string" && typeof parsed.id === "string") {
      return { updatedAt: parsed.u, id: parsed.id };
    }
  } catch {
    // Kursor rusak -> halaman pertama.
  }
  return undefined;
}

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Pull inkremental <= 50 KB; TRANSPORT hanya operasional tanpa PII/klinis. */
export async function pullChanges(
  query: unknown,
  auth: AuthContext,
): Promise<{
  data: SyncPullItem[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  const parsed = syncPullQuerySchema.parse(query);
  if (
    (auth.role === "PUSKESMAS" || auth.role === "RS") &&
    !auth.facilityId
  ) {
    throw new ApiError(403, "FORBIDDEN", "Akun tidak terhubung ke fasilitas.");
  }

  const rows = await listPullRows(
    { role: auth.role, facilityId: auth.facilityId },
    decodePullCursor(parsed.cursor),
    parsed.limit,
  );

  // F5/F6: sertakan ringkasan klinis & tindak lanjut HANYA untuk peran
  // klinis. TRANSPORT tidak pernah menerima field ini.
  const candidateIds = rows.slice(0, parsed.limit).map((row) => row.id);
  const [summaryRows, followUpRows] =
    auth.role === "TRANSPORT"
      ? [[], []]
      : await Promise.all([
          listSummariesForReferrals(candidateIds),
          listFollowUpsForReferrals(candidateIds),
        ]);
  const summaryByReferral = new Map(
    summaryRows.map((summary) => [summary.referral_id, summary]),
  );
  const followUpsByReferral = new Map<
    string,
    Awaited<ReturnType<typeof listFollowUpsForReferrals>>
  >();
  for (const followUp of followUpRows) {
    const list = followUpsByReferral.get(followUp.referral_id) ?? [];
    list.push(followUp);
    followUpsByReferral.set(followUp.referral_id, list);
  }

  const toItem = (row: (typeof rows)[number]): SyncPullItem => {
    const common = {
      id: row.id,
      referral_code: row.referral_code,
      status: row.status as SyncPullItem["status"],
      urgency: row.urgency as SyncPullItem["urgency"],
      is_emergency_override: row.is_emergency_override,
      weather_code: row.weather_code as SyncPullItem["weather_code"],
      from_facility_code: row.from_facility_code,
      to_facility_code: row.to_facility_code,
      clinical_completeness_pct: row.clinical_completeness_pct,
      decision_at_device: iso(row.decision_at_device) as string,
      received_at_server: iso(row.received_at_server),
      updated_at: iso(row.updated_at) as string,
    };
    if (auth.role === "TRANSPORT") return common;
    const summary = summaryByReferral.get(row.id);
    return {
      ...common,
      patient_id: row.patient_id,
      chief_complaint: row.chief_complaint ?? null,
      working_diagnosis: row.working_diagnosis ?? null,
      icd10_code: row.icd10_code ?? null,
      clinical_summary: summary ? toClinicalSummary(summary) : null,
      follow_ups: (followUpsByReferral.get(row.id) ?? []).map(toFollowUp),
    };
  };

  let page = rows.slice(0, parsed.limit);
  const build = (items: SyncPullItem[]) => ({
    data: items,
    pagination: {
      nextCursor: items.length > 0 ? encodePullCursor(rows[items.length - 1] as (typeof rows)[number]) : null,
      hasMore: rows.length > items.length,
      limit: parsed.limit,
    },
  });
  let response = build(page.map(toItem));
  while (
    page.length > 0 &&
    Buffer.byteLength(JSON.stringify(response), "utf8") > MAX_PAYLOAD_BYTES
  ) {
    page = page.slice(0, -1);
    response = build(page.map(toItem));
  }
  if (page.length === 0) {
    response = {
      data: [],
      pagination: { nextCursor: null, hasMore: rows.length > 0, limit: parsed.limit },
    };
  }

  await writeAudit({
    actorUserId: auth.userId,
    actorRole: auth.role,
    action: "SYNC_PULL",
    entityType: "SYNC",
    entityId: null,
    metadata: {
      items: response.data.length,
      role: auth.role,
      transport_only: auth.role === "TRANSPORT",
    },
  });
  return response;
}

export async function listSyncConflicts(query: {
  cursor?: string | undefined;
  limit: number;
}): Promise<{
  data: {
    id: string;
    entity_type: string;
    entity_id: string | null;
    conflict_type: string;
    resolution_status: string;
    received_at_server: string;
  }[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  let cursor: { receivedAt: string; id: string } | undefined;
  if (query.cursor) {
    try {
      const parsed = JSON.parse(
        Buffer.from(query.cursor, "base64url").toString("utf8"),
      ) as { receivedAt?: unknown; id?: unknown };
      if (typeof parsed.receivedAt === "string" && typeof parsed.id === "string") {
        cursor = { receivedAt: parsed.receivedAt, id: parsed.id };
      }
    } catch {
      cursor = undefined;
    }
  }
  const rows = await listConflictRows(cursor, query.limit);
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map((row) => ({
      id: row.id,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      conflict_type: row.conflict_type,
      resolution_status: row.resolution_status,
      received_at_server: iso(row.received_at_server) as string,
    })),
    pagination: {
      nextCursor:
        hasMore && last
          ? Buffer.from(
              JSON.stringify({
                receivedAt: iso(last.received_at_server),
                id: last.id,
              }),
              "utf8",
            ).toString("base64url")
          : null,
      hasMore,
      limit: query.limit,
    },
  };
}
