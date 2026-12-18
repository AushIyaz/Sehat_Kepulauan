import { ApiClientError } from "./api";

/** Pesan galat Bahasa Indonesia yang ramah, tanpa membocorkan detail token. */
export function pesanGalat(error: unknown): string {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case "UNAUTHORIZED":
        return "Username atau password salah, atau akun tidak aktif.";
      case "MFA_REQUIRED":
        return "Verifikasi MFA diperlukan untuk melanjutkan.";
      case "DEVICE_REVOKED":
        return "Perangkat ini telah dicabut atau dihapus. Hubungi DINKES bila perangkat diganti.";
      case "FORBIDDEN":
        return "Peran Anda tidak berhak melakukan tindakan ini.";
      case "VALIDATION_ERROR":
        return "Data yang dikirim tidak valid. Periksa kembali isian Anda.";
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
