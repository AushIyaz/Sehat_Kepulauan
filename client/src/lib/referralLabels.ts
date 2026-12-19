import {
  MINIMUM_DATASET,
  type AuthUser,
  type ReferralStatus,
  type RejectionReasonCode,
  type TransportDelayCategory,
  type TransportStatus,
  type Urgency,
  type WeatherCode,
} from "@sehatkepulauan/shared";

/** Label faskes (kode/nama), BUKAN username akun, untuk subjudul layar. */
export function facilityLabel(
  user: Pick<AuthUser, "facility_code" | "facility_type" | "username">,
): string {
  return user.facility_code ?? user.facility_type ?? user.username;
}

/** Label Bahasa Indonesia untuk kode elemen 12-elemen yang belum lengkap. */
export function missingElementLabel(kode: string): string {
  return MINIMUM_DATASET.find((element) => element.kode === kode)?.label ?? kode;
}

export const STATUS_LABEL: Record<ReferralStatus, string> = {
  DRAFT_LOCAL: "Draf lokal",
  PENDING_SYNC: "Menunggu sinkronisasi",
  SENT: "Terkirim ke RS",
  CONFIRMED: "Dikonfirmasi RS",
  REJECTED: "Ditolak RS",
  IN_TRANSIT: "Dalam perjalanan",
  ARRIVED: "Tiba di RS",
  SERVED: "Selesai dilayani",
  CANCELLED: "Dibatalkan",
};

export const URGENCY_LABEL: Record<Urgency, string> = {
  GAWAT_DARURAT: "Gawat darurat",
  MENDESAK: "Mendesak",
  RUTIN: "Rutin",
};

export const TRANSPORT_STATUS_LABEL: Record<TransportStatus, string> = {
  MENUNGGU: "Menunggu",
  MENUJU_PUSKESMAS: "Menuju Puskesmas",
  MENJEMPUT_PASIEN: "Menjemput pasien",
  MENUJU_RS: "Menuju RS",
  TIBA_DI_RS: "Tiba di RS",
  SELESAI: "Selesai",
  DIBATALKAN: "Dibatalkan",
};

export const WEATHER_LABEL: Record<WeatherCode, string> = {
  NORMAL: "Normal",
  HIGH_WAVE_BMKG: "Gelombang tinggi (BMKG)",
  EXTREME_WEATHER: "Cuaca ekstrem",
  OTHER: "Lainnya",
};

export const DELAY_CATEGORY_LABEL: Record<TransportDelayCategory, string> = {
  NONE: "Tidak ada keterlambatan",
  WEATHER: "Keterlambatan cuaca",
  OPERATIONAL: "Keterlambatan operasional",
};

export const FOLLOW_UP_STATUS_LABEL: Record<string, string> = {
  DIPESAN: "Menunggu",
  DILAKSANAKAN: "Dilaksanakan",
  TIDAK_DILAKSANAKAN: "Tidak dilaksanakan",
};

/** Format tanggal Indonesia DD/MM/YYYY (tanggal-saja tidak digeser zona waktu). */
export function formatTanggalIndonesia(
  value: string | number | Date | null | undefined,
): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export const REJECTION_LABEL: Record<RejectionReasonCode, string> = {
  BED_FULL: "Tempat tidur penuh",
  SPECIALIST_UNAVAILABLE: "Dokter spesialis tidak tersedia",
  EQUIPMENT_UNAVAILABLE: "Peralatan tidak tersedia",
  OUTSIDE_CAPABILITY: "Di luar kemampuan faskes",
  OTHER_WITH_NOTE: "Alasan lain (wajib catatan)",
};

export function statusTone(status: ReferralStatus): string {
  switch (status) {
    case "SENT":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "CONFIRMED":
      return "bg-teal-50 text-teal-700 border-teal-200";
    case "REJECTED":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "IN_TRANSIT":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "ARRIVED":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "SERVED":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "CANCELLED":
      return "bg-slate-100 text-slate-600 border-slate-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}
