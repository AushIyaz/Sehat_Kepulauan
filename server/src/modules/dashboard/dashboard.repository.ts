import { db } from "../../db/knex.js";

/** Agregasi F9 langsung dari DB; tidak pernah memilih kolom PII pasien. */

export async function totalReferrals(): Promise<number> {
  const row = await db("referrals").count({ count: "*" }).first();
  return Number(row?.count ?? 0);
}

export async function statusDistribution(): Promise<
  { status: string; count: number }[]
> {
  const rows = (await db("referrals")
    .groupBy("status")
    .select("status")
    .count({ count: "*" })
    .orderBy("status")) as { status: string; count: string | number }[];
  return rows.map((row) => ({
    status: row.status,
    count: Number(row.count),
  }));
}

/** Rata-rata menit dari keputusan perangkat ke layanan selesai (clamp >= 0). */
export async function avgResponseMinutes(): Promise<number | null> {
  const row = await db("referrals")
    .whereNotNull("served_at")
    .select(
      db.raw(
        "avg(greatest(0, extract(epoch from (served_at - decision_at_device)) / 60)) as avg_minutes",
      ),
    )
    .first();
  const value = (row as { avg_minutes: string | null } | undefined)?.avg_minutes;
  if (value === null || value === undefined) return null;
  return Math.round(Number(value) * 10) / 10;
}

export async function villageDistribution(): Promise<
  { village_code: string | null; village_name: string | null; count: number }[]
> {
  const rows = (await db("referrals as r")
    .join("patients as p", "p.id", "r.patient_id")
    .leftJoin("villages as v", "v.id", "p.village_id")
    .groupBy("v.code", "v.name")
    .select("v.code as village_code", "v.name as village_name")
    .count({ count: "*" })
    .orderBy("count", "desc")) as {
    village_code: string | null;
    village_name: string | null;
    count: string | number;
  }[];
  return rows.map((row) => ({
    village_code: row.village_code,
    village_name: row.village_name,
    count: Number(row.count),
  }));
}

export async function delaySummary(): Promise<{
  weather_updates: number;
  operational_updates: number;
  weather_delay_minutes: number;
  operational_delay_minutes: number;
  by_weather_code: Record<string, number>;
}> {
  const byCategory = await db("transport_updates")
    .groupBy("delay_category")
    .select("delay_category")
    .count({ count: "*" })
    .select(db.raw("coalesce(sum(operational_delay_minutes), 0) as operational_minutes"))
    .select(
      db.raw(
        "coalesce(sum(greatest(0, extract(epoch from (received_at_server - eta_at)) / 60)), 0) as weather_minutes",
      ),
    );

  let weatherUpdates = 0;
  let operationalUpdates = 0;
  let weatherDelayMinutes = 0;
  let operationalDelayMinutes = 0;
  for (const row of byCategory as {
    delay_category: string;
    count: string | number;
    operational_minutes: string | number;
    weather_minutes: string | number;
  }[]) {
    if (row.delay_category === "WEATHER") {
      weatherUpdates += Number(row.count);
      weatherDelayMinutes += Math.round(Number(row.weather_minutes));
    } else if (row.delay_category === "OPERATIONAL") {
      operationalUpdates += Number(row.count);
      operationalDelayMinutes += Number(row.operational_minutes);
    }
  }

  const weatherRows = await db("transport_updates")
    .groupBy("weather_code")
    .select("weather_code")
    .count({ count: "*" });
  const byWeatherCode: Record<string, number> = {};
  for (const row of weatherRows as { weather_code: string; count: string | number }[]) {
    byWeatherCode[row.weather_code] = Number(row.count);
  }

  return {
    weather_updates: weatherUpdates,
    operational_updates: operationalUpdates,
    weather_delay_minutes: weatherDelayMinutes,
    operational_delay_minutes: operationalDelayMinutes,
    by_weather_code: byWeatherCode,
  };
}
