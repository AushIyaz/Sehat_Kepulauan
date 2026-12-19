/**
 * Enum baku Gate 0 Teknis — dipakai klien dan server.
 * Nilai adalah kode stabil API (Bahasa Inggris teknis yang sudah lazim);
 * label antarmuka tetap 100% Bahasa Indonesia di lapisan UI.
 */

/** Peran pengguna internal. Pasien secara sadar TIDAK punya role/akun (AGENTS.md §2). */
export const ROLES = ["PUSKESMAS", "RS", "TRANSPORT", "DINKES"] as const;
export type Role = (typeof ROLES)[number];
/** Alias historis scaffolding (`USER_ROLES`/`UserRole`) — jangan pakai untuk kode baru. */
export const USER_ROLES = ROLES;
export type UserRole = Role;

export const FACILITY_TYPES = ["PUSKESMAS", "RS", "DINKES"] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number];

/**
 * Status rujukan baku Iterasi 1.
 * `DRAFT_LOCAL`/`PENDING_SYNC` adalah status di perangkat sebelum diterima
 * server; status yang tersimpan di server mengikuti sisa alur ini.
 */
export const REFERRAL_STATUSES = [
  "DRAFT_LOCAL",
  "PENDING_SYNC",
  "SENT",
  "CONFIRMED",
  "REJECTED",
  "IN_TRANSIT",
  "ARRIVED",
  "SERVED",
  "CANCELLED",
] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

/**
 * Tingkat urgensi. `GAWAT_DARURAT` mengaktifkan mode F4
 * "Kirim Dulu, Data Menyusul" (BR-03): tombol tolak di RS dimatikan.
 */
export const URGENCIES = ["GAWAT_DARURAT", "MENDESAK", "RUTIN"] as const;
export type Urgency = (typeof URGENCIES)[number];

/** Kode cuaca BMKG untuk konteks penjemputan/transport kepulauan. */
export const WEATHER_CODES = [
  "NORMAL",
  "HIGH_WAVE_BMKG",
  "EXTREME_WEATHER",
  "OTHER",
] as const;
export type WeatherCode = (typeof WEATHER_CODES)[number];

/**
 * Kode alasan penolakan rujukan (BR-04). Penolakan non-darurat wajib kode
 * alasan DAN alternatif; `OTHER_WITH_NOTE` juga wajib catatan penjelasan.
 */
export const REJECTION_REASON_CODES = [
  "BED_FULL",
  "SPECIALIST_UNAVAILABLE",
  "EQUIPMENT_UNAVAILABLE",
  "OUTSIDE_CAPABILITY",
  "OTHER_WITH_NOTE",
] as const;
export type RejectionReasonCode = (typeof REJECTION_REASON_CODES)[number];
/** Alias historis scaffolding — jangan pakai untuk kode baru. */
export const REFERRAL_REJECTION_REASONS = REJECTION_REASON_CODES;
export type ReferralRejectionReason = RejectionReasonCode;

/** Jenis konflik sinkronisasi yang dicatat di `sync_conflicts` (server). */
export const CONFLICT_TYPES = [
  "STATUS_COLLISION",
  "FIELD_MISMATCH",
  "VERSION_MISMATCH",
  "DUPLICATE_IDENTITY",
] as const;
export type ConflictType = (typeof CONFLICT_TYPES)[number];

/** Aksi audit append-only (`audit_logs`) — nilai ini juga di-check di DB. */
export const AUDIT_ACTIONS = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "MFA_VERIFIED",
  "MFA_FAILED",
  "LOGOUT",
  "DEVICE_REVOKED",
  "PATIENT_CREATED",
  "PATIENT_VIEWED",
  "PATIENT_MERGED",
  "REFERRAL_CREATED",
  "REFERRAL_STATUS_CHANGED",
  "REFERRAL_REJECTED",
  "REFERRAL_SUPPLEMENTED",
  "CLINICAL_SUMMARY_CREATED",
  "CLINICAL_SUMMARY_UPDATED",
  "FOLLOW_UP_CREATED",
  "FOLLOW_UP_COMPLETED",
  "TRANSPORT_UPDATE_RECORDED",
  "SYNC_CONFLICT_RESOLVED",
  "SYNC_PUSH",
  "SYNC_PULL",
  "MIGRATION_BLOCKED_PRE_DPIA",
  "DATA_EXPORTED",
  // Perluasan F8 (Prompt 1A): enrollment MFA, deteksi reuse refresh
  // token, penolakan RBAC, dan remote wipe. Constraint DB diperluas
  // migrasi 20260102000000_f8_auth_security dengan daftar yang sama.
  "MFA_ENROLLMENT_STARTED",
  "MFA_ENROLLED",
  "REFRESH_TOKEN_REUSE",
  "RBAC_FORBIDDEN",
  "WIPE_REQUESTED",
  "WIPE_ACKED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Kode error baku envelope `{ error: { code, message, details? } }`.
 * Delapan kode pertama adalah kontrak Gate 0; sisanya dipakai
 * handler dasar server (tidak ditemukan, galat internal, stub).
 */
export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "MFA_REQUIRED",
  "DEVICE_REVOKED",
  "FORBIDDEN",
  "IDEMPOTENCY_CONFLICT",
  "CONFLICT",
  "UNPROCESSABLE_ENTITY",
  "PRE_DPIA_BLOCKED",
  "NOT_FOUND",
  "INTERNAL_ERROR",
  "NOT_IMPLEMENTED",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/*
 * Enum stub Iterasi 2/3 di bawah ini dipertahankan apa adanya:
 * bentuk akhirnya menyusul iterasinya masing-masing (AGENTS.md §9).
 */

export const TRANSPORT_STATUSES = [
  "MENUNGGU",
  "MENUJU_PUSKESMAS",
  "MENJEMPUT_PASIEN",
  "MENUJU_RS",
  "TIBA_DI_RS",
  "SELESAI",
  "DIBATALKAN",
] as const;
export type TransportStatus = (typeof TRANSPORT_STATUSES)[number];

export const FOLLOW_UP_STATUSES = [
  "DIPESAN",
  "DILAKSANAKAN",
  "TIDAK_DILAKSANAKAN",
] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const CONSULTATION_STATUSES = [
  "DIAJUKAN",
  "MENUNGGU_JAWABAN",
  "SELESAI",
  "DITUTUP",
] as const;
export type ConsultationStatus = (typeof CONSULTATION_STATUSES)[number];
