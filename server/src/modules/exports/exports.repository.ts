import { db } from "../../db/knex.js";

/** Baris ekspor: TIDAK memilih nama/NIK/kontak pasien sama sekali. */
export interface ExportRow {
  referral_id: string;
  referral_code: string;
  patient_id: string;
  from_facility_code: string;
  to_facility_code: string;
  status: string;
  urgency: string;
  is_emergency_override: boolean;
  icd10_code: string | null;
  weather_code: string;
  decision_at_device: Date | string;
  received_at_server: Date | string | null;
  confirmed_at: Date | string | null;
  served_at: Date | string | null;
  wait_time_minutes: number | null;
  transport_delay_category: string | null;
  transport_operational_delay: number | null;
  transport_weather_code: string | null;
}

export async function listExportRows(limit = 500): Promise<ExportRow[]> {
  return db("referrals as r")
    .join("facilities as ff", "ff.id", "r.from_facility_id")
    .join("facilities as tf", "tf.id", "r.to_facility_id")
    .joinRaw(
      `left join lateral (
        select delay_category, operational_delay_minutes, weather_code
        from transport_updates tu
        where tu.referral_id = r.id
        order by tu.received_at_server desc nulls last
        limit 1
      ) as t on true`,
    )
    .select(
      "r.id as referral_id",
      "r.referral_code",
      "r.patient_id",
      "ff.code as from_facility_code",
      "tf.code as to_facility_code",
      "r.status",
      "r.urgency",
      "r.is_emergency_override",
      "r.icd10_code",
      "r.weather_code",
      "r.decision_at_device",
      "r.received_at_server",
      "r.confirmed_at",
      "r.served_at",
      "r.wait_time_minutes",
      "t.delay_category as transport_delay_category",
      "t.operational_delay_minutes as transport_operational_delay",
      "t.weather_code as transport_weather_code",
    )
    .orderBy("r.received_at_server", "desc")
    .limit(limit);
}
