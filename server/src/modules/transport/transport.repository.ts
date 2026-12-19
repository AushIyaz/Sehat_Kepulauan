import { db } from "../../db/knex.js";
import type { TransportAssignmentSummary } from "@sehatkepulauan/shared";

/** Repo transport (stub Iterasi 1) — TODO: query tabel `transport_updates`. */
export async function listTransportUpdatesStub(): Promise<never[]> {
  return [];
}

/**
 * Penugasan untuk peran TRANSPORT (guardrail US-TRP-01/F8): SELECT hanya
 * kolom operasional — tidak ada kolom klinis yang diambil sama sekali.
 */
export async function listTransportAssignmentRows(options: {
  cursor?: { createdAt: string; id: string } | undefined;
  limit: number;
}): Promise<
  (TransportAssignmentSummary & { created_at: Date | string })[]
> {
  const query = db("referrals as r")
    .select(
      "r.id as id",
      "r.id as referral_id",
      "r.referral_code as referral_code",
      "r.status as status",
      "ff.code as from_facility_code",
      "tf.code as to_facility_code",
      "r.weather_code as weather_code",
      db.raw("NULL as scheduled_at"),
      "r.created_at as created_at",
    )
    .join("facilities as ff", "ff.id", "r.from_facility_id")
    .join("facilities as tf", "tf.id", "r.to_facility_id")
    // Hanya rujukan yang SUDAH dikonfirmasi RS; proyeksi kolom eksplisit
    // non-klinis di atas (tanpa SELECT *).
    .where("r.status", "CONFIRMED");
  if (options.cursor) {
    query.whereRaw("(r.created_at, r.id) < (?, ?)", [
      options.cursor.createdAt,
      options.cursor.id,
    ]);
  }
  query.orderBy("r.created_at", "desc").orderBy("r.id", "desc");
  query.limit(options.limit + 1);
  return (await query) as never;
}
