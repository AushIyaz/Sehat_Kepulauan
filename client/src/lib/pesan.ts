import { ApiClientError } from "./api";

export type KonteksGalat = "login" | "mfa" | "umum";

/**
 * Pesan galat Bahasa Indonesia. Konteks penting: 401 saat verifikasi
 * MFA/TOTP BUKAN kredensial login salah, dan 401 di layar lain berarti
 * sesi berakhir.
 */
export function pesanGalat(
  error: unknown,
  konteks: KonteksGalat = "umum",
): string {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case "UNAUTHORIZED":
        if (konteks === "mfa") {
          return "Kode MFA/recovery tidak valid, sudah pernah dipakai, atau sesi verifikasi kedaluwarsa. Ulangi dari login.";
        }
        if (konteks === "login") {
          return "Username atau password salah, atau akun tidak aktif.";
        }
        return "Sesi tidak valid atau telah berakhir. Silakan masuk kembali.";
      case "MFA_REQUIRED":
        return "Verifikasi MFA diperlukan untuk melanjutkan.";
      case "DEVICE_REVOKED":
        return "Perangkat ini telah dicabut atau dihapus. Hubungi DINKES bila perangkat diganti.";
      case "FORBIDDEN":
        return "Peran Anda tidak berhak melakukan tindakan ini.";
      case "VALIDATION_ERROR":
        return "Data yang dikirim tidak valid. Periksa kembali isian Anda.";
      case "UNPROCESSABLE_ENTITY":
        return error.message;
      case "IDEMPOTENCY_CONFLICT":
        return "Permintaan sebelumnya sudah diproses. Ulangi dengan mengirim form baru.";
      case "CONFLICT":
        return "Status data berubah. Muat ulang lalu coba lagi.";
      case "NOT_FOUND":
        return "Data tidak ditemukan.";
      default:
        return error.message;
    }
  }
  if (error instanceof TypeError) {
    return "Tidak dapat menghubungi server. Periksa koneksi lalu coba lagi.";
  }
  return error instanceof Error ? error.message : "Terjadi kesalahan tak terduga.";
}
