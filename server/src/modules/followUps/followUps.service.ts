import { randomUUID } from "node:crypto";
import type {
  CreateFollowUpInput,
  FollowUp,
  FollowUpQuery,
  FollowUpSummary,
  UpdateFollowUpInput,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import {
  denyFacilityAccess,
  requireFacility,
} from "../../lib/facilityAccess.js";
import {
  findReferralById,
  lockReferral,
} from "../referrals/referrals.repository.js";
import {
  findFollowUpById,
  insertFollowUp,
  listFollowUpRows,
  lockFollowUp,
  summaryCounts,
  updateFollowUp,
  type FollowUpRow,
} from "./followUps.repository.js";

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateOnly(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

export function toFollowUp(row: FollowUpRow): FollowUp {
  return {
    id: row.id,
    referral_id: row.referral_id,
    referral_code: row.referral_code,
    facility_id: row.facility_id,
    facility_code: row.facility_code,
    status: row.status as FollowUp["status"],
    due_at: toIso(row.due_at) as string,
    scheduled_date: dateOnly(row.scheduled_date),
    control_date: dateOnly(row.control_date),
    instructions: row.instructions ?? "",
    medication_plan: row.medication_plan,
    notes: row.notes,
    source: row.source as FollowUp["source"],
    decision_at_device: toIso(row.decision_at_device) as string,
    received_at_server: toIso(row.received_at_server),
    completed_at: toIso(row.completed_at),
    completed_decision_at_device: toIso(row.completed_decision_at_device),
    created_at: toIso(row.created_at) as string,
    updated_at: toIso(row.updated_at) as string,
  };
}

/**
 * RS membuat instruksi pasca-rawat/rujuk balik setelah SERVED.
 * due_at = received_at_server (server) + 14 hari; decision_at_device klien
 * tetap disimpan terpisah (BR-05).
 */
export async function createFollowUp(
  referralId: string,
  input: CreateFollowUpInput,
  auth: AuthContext,
): Promise<FollowUp> {
  if (auth.role !== "RS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya RS tujuan yang dapat membuat rujuk balik.");
  }
  const referral = await findReferralById(referralId);
  if (!referral) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  if (referral.to_facility_id !== auth.facilityId) {
    await denyFacilityAccess(
      auth,
      "REFERRAL",
      referralId,
      `/api/v1/referrals/${referralId}/follow-ups`,
    );
  }

  return db.transaction(async (trx) => {
    const locked = await lockReferral(trx, referralId);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
    if (locked.status !== "SERVED") {
      throw new ApiError(
        409,
        "CONFLICT",
        "Rujuk balik hanya dapat dibuat setelah layanan selesai (SERVED).",
      );
    }
    const followUpId = input.follow_up_id ?? randomUUID();
    const existing = await findFollowUpById(followUpId, trx);
    if (existing) {
      if (existing.referral_id !== referralId) {
        throw new ApiError(409, "CONFLICT", "ID tindak lanjut sudah dipakai rujukan lain.");
      }
      return toFollowUp(existing);
    }

    const now = new Date();
    const row = await insertFollowUp(
      {
        id: followUpId,
        referral_id: referralId,
        facility_id: locked.from_facility_id,
        status: "DIPESAN",
        due_at: new Date(now.getTime() + FOURTEEN_DAYS_MS),
        scheduled_date: null,
        control_date: input.control_date ?? null,
        instructions: input.instructions,
        medication_plan: input.medication_plan ?? null,
        notes: input.notes ?? null,
        source: "SERVED",
        client_mutation_id: followUpId,
        decision_at_device: new Date(input.decision_at_device),
        received_at_server: now,
        created_by_user_id: auth.userId,
      },
      trx,
    );
    await trx("referrals").where({ id: referralId }).update({ updated_at: new Date() });
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "FOLLOW_UP_CREATED",
        entityType: "FOLLOW_UP",
        entityId: row.id,
        metadata: {
          referral_id: referralId,
          facility_id: row.facility_id,
          due_at: toIso(row.due_at),
          source: row.source,
        },
      },
      trx,
    );
    return toFollowUp(row);
  });
}

function decodeCursor(
  cursor: string | undefined,
): { dueAt: string; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { d?: unknown; id?: unknown };
    if (typeof parsed.d === "string" && typeof parsed.id === "string") {
      return { dueAt: parsed.d, id: parsed.id };
    }
  } catch {
    // kursor rusak -> halaman pertama
  }
  return undefined;
}

export async function listFollowUps(
  query: FollowUpQuery,
  auth: AuthContext,
): Promise<{
  data: FollowUp[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Daftar tindak lanjut hanya untuk PUSKESMAS asal.");
  }
  const facilityId = requireFacility(auth);
  const rows = await listFollowUpRows({
    facilityId,
    status: query.status,
    due: query.due,
    cursor: decodeCursor(query.cursor),
    limit: query.limit,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map(toFollowUp),
    pagination: {
      nextCursor:
        hasMore && last
          ? Buffer.from(
              JSON.stringify({ d: last.cursor_due_at, id: last.id }),
              "utf8",
            ).toString("base64url")
          : null,
      hasMore,
      limit: query.limit,
    },
  };
}

/** Hitungan kartu Beranda yang saling lepas (aktif/jatuh tempo/selesai). */
export async function getFollowUpSummary(auth: AuthContext): Promise<FollowUpSummary> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Ringkasan tindak lanjut hanya untuk PUSKESMAS.");
  }
  return summaryCounts(requireFacility(auth), new Date());
}

/** Puskesmas asal menandai selesai; status final sama idempoten, beda 409. */
export async function completeFollowUp(
  id: string,
  input: UpdateFollowUpInput,
  auth: AuthContext,
): Promise<FollowUp> {
  if (auth.role !== "PUSKESMAS") {
    throw new ApiError(403, "FORBIDDEN", "Hanya PUSKESMAS asal yang menandai tindak lanjut.");
  }
  const facilityId = requireFacility(auth);
  const pre = await findFollowUpById(id);
  if (!pre) throw new ApiError(404, "NOT_FOUND", "Tindak lanjut tidak ditemukan.");
  if (pre.facility_id !== facilityId) {
    await denyFacilityAccess(auth, "FOLLOW_UP", id, `/api/v1/follow-ups/${id}`);
  }

  return db.transaction(async (trx) => {
    const locked = await lockFollowUp(trx, id);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Tindak lanjut tidak ditemukan.");
    const finalStatuses = ["DILAKSANAKAN", "TIDAK_DILAKSANAKAN"];
    if (finalStatuses.includes(locked.status)) {
      if (locked.status === input.status) return toFollowUp(locked);
      throw new ApiError(
        409,
        "CONFLICT",
        `Tindak lanjut sudah final (${locked.status}) dan tidak dapat diubah.`,
      );
    }

    await updateFollowUp(
      id,
      {
        status: input.status,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        completed_at: new Date(),
        completed_by_user_id: auth.userId,
        completed_decision_at_device: new Date(input.decision_at_device),
      },
      trx,
    );
    await trx("follow_ups").where({ id }).update({ updated_at: new Date() });
    await trx("referrals")
      .where({ id: locked.referral_id })
      .update({ updated_at: new Date() });
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "FOLLOW_UP_COMPLETED",
        entityType: "FOLLOW_UP",
        entityId: id,
        metadata: {
          referral_id: locked.referral_id,
          final_status: input.status,
        },
      },
      trx,
    );
    return toFollowUp((await findFollowUpById(id, trx)) as FollowUpRow);
  });
}
