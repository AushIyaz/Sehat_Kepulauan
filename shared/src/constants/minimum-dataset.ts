/**
 * 12 elemen data minimum rujukan — DRAF pra-M7 (Gate 0 Teknis).
 *
 * Daftar ini adalah KONFIGURASI terstruktur, bukan konstanta lepas:
 * - `fields` menunjuk nama field payload rujukan (`createReferralSchema`).
 * - `requiredNormal`       : wajib pada rujukan normal (semua urgensi
 *                            selain `GAWAT_DARURAT`).
 * - `requiredEmergencyOverride` : tetap wajib saat mode F4
 *                            "Kirim Dulu, Data Menyusul" (`GAWAT_DARURAT`,
 *                            BR-03). Elemen yang tidak wajib di mode darurat
 *                            menyusul lewat `PATCH /referrals/{id}/supplement`.
 * - `validation`           : `all` = semua field grup harus terisi;
 *                            `any` = cukup salah satu (grup diagnosis).
 *
 * Setelah pengesahan SME (M7), elemen cukup diubah di file ini —
 * `createReferralSchema` membaca flag di sini lewat `superRefine`,
 * sehingga form tidak perlu dibongkar.
 */
export interface MinimumDataElement {
  /** Kode stabil elemen (dipakai di pesan validasi & dokumentasi). */
  kode: string;
  /** Label Bahasa Indonesia untuk form & pesan error. */
  label: string;
  /** Nama field payload rujukan yang membentuk elemen ini. */
  fields: readonly string[];
  /** Cara memeriksa kelengkapan grup multi-field. */
  validation: "all" | "any";
  /** Wajib pada rujukan normal (12 elemen lengkap). */
  requiredNormal: boolean;
  /** Tetap wajib pada override darurat F4 (`GAWAT_DARURAT`). */
  requiredEmergencyOverride: boolean;
}

export const MINIMUM_DATASET: readonly MinimumDataElement[] = [
  {
    kode: "RUJUKAN_ID",
    label: "ID rujukan unik dari perangkat (UUID sisi klien)",
    fields: ["referral_id"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
  {
    kode: "PASIEN_ID",
    label: "ID pasien dari perangkat (UUID sisi klien, tanpa akun pasien)",
    fields: ["patient_id"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
  {
    kode: "FASILITAS_PERUJUK",
    label: "Fasilitas perujuk (from_facility_code)",
    fields: ["from_facility_code"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
  {
    kode: "FASILITAS_TUJUAN",
    label: "Fasilitas tujuan (to_facility_code)",
    fields: ["to_facility_code"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
  {
    kode: "KLASIFIKASI_KEGAWATAN",
    label: "Klasifikasi kegawatan / urgensi (menentukan F4)",
    fields: ["urgency"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
  {
    kode: "USIA_JENIS_KELAMIN",
    label: "Usia dan jenis kelamin pasien",
    fields: ["age_years", "sex"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "DIAGNOSIS_ICD10",
    label: "Diagnosis kerja dan/atau kode ICD-10",
    fields: ["working_diagnosis", "icd10_code"],
    validation: "any",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "KELUHAN_UTAMA",
    label: "Keluhan utama",
    fields: ["chief_complaint"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "TANDA_VITAL",
    label: "Tanda vital terakhir",
    fields: ["vital_signs"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "TINDAKAN_DIBERIKAN",
    label: "Tindakan yang sudah diberikan",
    fields: ["treatments_given"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "ALASAN_RUJUKAN",
    label: "Alasan rujukan / kebutuhan klinis",
    fields: ["referral_reason"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: false,
  },
  {
    kode: "DECISION_AT_DEVICE",
    label: "Cap waktu keputusan di perangkat (decision_at_device, BR-05)",
    fields: ["decision_at_device"],
    validation: "all",
    requiredNormal: true,
    requiredEmergencyOverride: true,
  },
] as const;

/** Alias nama historis scaffolding — nilai sama dengan `MINIMUM_DATASET`. */
export const MINIMUM_DATA_ELEMENTS_12 = MINIMUM_DATASET;

export type MinimumDataElementCode =
  (typeof MINIMUM_DATASET)[number]["kode"];

/**
 * Periksa kelengkapan payload terhadap daftar minimum.
 * Dipakai `createReferralSchema`; diekspor agar bisa diuji/dipakai form
 * klien (mis. indikator kelengkapan F4) tanpa menyalin aturan.
 *
 * Mengembalikan daftar isu (kode elemen + pesan Bahasa Indonesia);
 * array kosong berarti payload lengkap untuk klasifikasinya.
 */
export function checkMinimumDataset(
  payload: Record<string, unknown>,
  urgency: string | undefined,
): { kode: string; message: string }[] {
  const emergency = urgency === "GAWAT_DARURAT";
  const issues: { kode: string; message: string }[] = [];

  for (const element of MINIMUM_DATASET) {
    const required = emergency
      ? element.requiredEmergencyOverride
      : element.requiredNormal;
    if (!required) continue;

    const present = (field: string): boolean => {
      const value = payload[field];
      if (value === undefined || value === null) return false;
      if (typeof value === "string") return value.trim().length > 0;
      return true;
    };

    const satisfied =
      element.validation === "any"
        ? element.fields.some(present)
        : element.fields.every(present);

    if (!satisfied) {
      issues.push({
        kode: element.kode,
        message: `Elemen data minimum belum lengkap: ${element.label}.`,
      });
    }
  }
  return issues;
}
