import type {
  CreateTransportUpdateInput,
  CursorPageQuery,
  TransportAssignmentSummary,
  TransportHistoryItem,
  TransportHistoryQuery,
  TransportUpdateSummary,
} from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import {
  findReferralById,
  lockReferral,
} from "../referrals/referrals.repository.js";
import {
  findTransportUpdateByClientMutation,
  insertTransportUpdate,
  listTransportAssignmentRows,
  listTransportHistoryRows,
  type TransportUpdateRow,
} from "./transport.repository.js";

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNumber(value: string | number | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function toTransportUpdateSummary(
  row: TransportUpdateRow,
): TransportUpdateSummary {
  return {
    id: row.id,
    referral_id: row.referral_id,
    referral_code: row.referral_code,
    vehicle_code: row.vehicle_code,
    status: row.status as TransportUpdateSummary["status"],
    weather_code: row.weather_code as TransportUpdateSummary["weather_code"],
    delay_category:
      row.delay_category as TransportUpdateSummary["delay_category"],
    operational_delay_minutes: row.operational_delay_minutes,
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    note: row.note,
    eta_at: toIso(row.eta_at),
    scheduled_at: toIso(row.scheduled_at),
    departed_at: toIso(row.departed_at),
    decision_at_device: toIso(row.decision_at_device) as string,
    received_at_server: toIso(row.received_at_server),
  };
}

/**
 * BR-07: cuaca ekstrem (HIGH_WAVE_BMKG/EXTREME_WEATHER) diklasifikasikan
 * WEATHER dan operational_delay_minutes = 0. Keterlambatan operasional
 * hanya dihitung saat cuaca normal.
 */
export function classifyTransportDelay(
  input: {
    weather_code: string;
    eta_at?: string | undefined;
    scheduled_at?: string | undefined;
    departed_at?: string | undefined;
  },
  now: Date,
): { delay_category: "NONE" | "WEATHER" | "OPERATIONAL"; operational_delay_minutes: number } {
  if (
    input.weather_code === "HIGH_WAVE_BMKG" ||
    input.weather_code === "EXTREME_WEATHER"
  ) {
    return { delay_category: "WEATHER", operational_delay_minutes: 0 };
  }
  const reference = input.eta_at ?? input.scheduled_at ?? input.departed_at;
  if (!reference) return { delay_category: "NONE", operational_delay_minutes: 0 };
  const diffMinutes = Math.round(
    (now.getTime() - new Date(reference).getTime()) / 60_000,
  );
  return diffMinutes > 0
    ? { delay_category: "OPERATIONAL", operational_delay_minutes: diffMinutes }
    : { delay_category: "NONE", operational_delay_minutes: 0 };
}

function encodeCursor(key: string, id: string): string {
  return Buffer.from(JSON.stringify({ k: key, id }), "utf8").toString("base64url");
}

function decodeCursor(
  cursor: string | undefined,
): { key: string; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { k?: unknown; id?: unknown };
    if (typeof parsed.k === "string" && typeof parsed.id === "string") {
      return { key: parsed.k, id: parsed.id };
    }
  } catch {
    // Kursor rusak -> halaman pertama.
  }
  return undefined;
}

/** Penugasan TRANSPORT (CONFIRMED/IN_TRANSIT) tanpa data klinis. */
export async function listTransportAssignments(query: CursorPageQuery): Promise<{
  data: TransportAssignmentSummary[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  const decoded = decodeCursor(query.cursor);
  const rows = await listTransportAssignmentRows({
    cursor: decoded ? { createdAt: decoded.key, id: decoded.id } : undefined,
    limit: query.limit,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map(({ created_at: _createdAt, ...assignment }) => assignment),
    pagination: {
      nextCursor:
        hasMore && last
          ? encodeCursor(
              last.created_at instanceof Date
                ? last.created_at.toISOString()
                : new Date(last.created_at).toISOString(),
              last.id,
            )
          : null,
      hasMore,
      limit: query.limit,
    },
  };
}

/** Riwayat perjalanan selesai/dibatalkan (operasional, tanpa PII klinis). */
export async function listTransportHistory(
  query: TransportHistoryQuery,
): Promise<{
  data: TransportHistoryItem[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  const decoded = decodeCursor(query.cursor);
  const rows = await listTransportHistoryRows({
    cursor: decoded ? { receivedAt: decoded.key, id: decoded.id } : undefined,
    limit: query.limit,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map(({ id: _id, cursor_received_at: _cursor, ...item }) => item),
    pagination: {
      nextCursor:
        hasMore && last ? encodeCursor(last.cursor_received_at, last.id) : null,
      hasMore,
      limit: query.limit,
    },
  };
}

/**
 * POST /transport/updates: hanya rujukan CONFIRMED/IN_TRANSIT, idempoten
 * via client_mutation_id, received_at_server dari server (BR-05).
 */
export async function createTransportUpdate(
  input: CreateTransportUpdateInput,
  auth: AuthContext,
): Promise<TransportUpdateSummary> {
  if (auth.role !== "TRANSPORT") {
    throw new ApiError(403, "FORBIDDEN", "Hanya peran TRANSPORT yang boleh mengirim pembaruan.");
  }
  const referral = await findReferralById(input.referral_id);
  if (!referral) {
    throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
  }

  const now = new Date();
  return db.transaction(async (trx) => {
    const locked = await lockReferral(trx, input.referral_id);
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Rujukan tidak ditemukan.");
    if (!["CONFIRMED", "IN_TRANSIT"].includes(locked.status)) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Pembaruan transport hanya untuk rujukan CONFIRMED/IN_TRANSIT.",
      );
    }
    const existing = await findTransportUpdateByClientMutation(
      input.client_mutation_id,
      trx,
    );
    if (existing) return toTransportUpdateSummary(existing);

    const delay = classifyTransportDelay(input, now);
    const row = await insertTransportUpdate(
      {
        referral_id: input.referral_id,
        vehicle_code: input.vehicle_code ?? null,
        status: input.status,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        eta_at: input.eta_at ? new Date(input.eta_at) : null,
        scheduled_at: input.scheduled_at ? new Date(input.scheduled_at) : null,
        departed_at: input.departed_at ? new Date(input.departed_at) : null,
        weather_code: input.weather_code,
        delay_category: delay.delay_category,
        operational_delay_minutes: delay.operational_delay_minutes,
        note: input.note ?? null,
        client_mutation_id: input.client_mutation_id,
        decision_at_device: new Date(input.decision_at_device),
        received_at_server: now,
        created_by_user_id: auth.userId,
      },
      trx,
    );

    // Kursor sync/pull berbasis referrals.updated_at harus menangkap cuaca.
    await trx("referrals")
      .where({ id: input.referral_id })
      .update({ weather_code: input.weather_code, updated_at: now });

    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "TRANSPORT_UPDATE_RECORDED",
        entityType: "TRANSPORT_UPDATE",
        entityId: row.id,
        metadata: {
          referral_id: input.referral_id,
          weather_code: input.weather_code,
          delay_category: delay.delay_category,
          operational_delay_minutes: delay.operational_delay_minutes,
        },
      },
      trx,
    );
    return toTransportUpdateSummary(row);
  });
}
