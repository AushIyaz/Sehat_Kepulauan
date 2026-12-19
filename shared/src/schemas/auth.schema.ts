import { z } from "zod";
import { FACILITY_TYPES, ROLES } from "../enums.js";

/**
 * Kontrak auth + MFA + perangkat F8 (Prompt 1A, mengikuti ADR-001).
 * Default sesi pra-DPIA: access JWT 15 menit, refresh token 7 hari
 * revocable di server, idle lock klien 15 menit.
 * MFA berbasis flag per user/role: RS SELALU wajib; PUSKESMAS/DINKES
 * configurable lewat env (`MFA_REQUIRED_FOR_*`) menunggu DPIA A6.
 *
 * Alur token terbatas (bukan full access token):
 * - login + MFA wajib & sudah enroll -> `token_purpose: MFA_CHALLENGE`,
 *   token challenge berumur pendek di `challenge_token`, dikirim sebagai
 *   Bearer ke `POST /auth/mfa/verify`.
 * - login + MFA wajib & belum enroll -> `token_purpose: MFA_ENROLLMENT`,
 *   token terbatas di `enrollment_token`, hanya untuk
 *   `POST /auth/mfa/enroll` lalu `POST /auth/mfa/verify`.
 * - verifikasi berhasil -> `token_purpose: ACCESS`, access JWT
 *   (`mfaVerified: true`) di `access_token` + refresh token revocable.
 */
export const TOKEN_PURPOSES = ["ACCESS", "MFA_CHALLENGE", "MFA_ENROLLMENT"] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

export const loginRequestSchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(1).max(128),
  /** ID perangkat klien (UUID), dipakai untuk pencabutan sesi/perangkat. */
  device_id: z.string().uuid().optional(),
  device_name: z.string().max(128).optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  role: z.enum(ROLES),
  facility_id: z.string().uuid().nullable(),
  facility_type: z.enum(FACILITY_TYPES).nullable(),
  /** Kode faskes stabil (cth. PKM-MLK-01) untuk label UI, bukan username. */
  facility_code: z.string().nullable(),
  mfa_enabled: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/**
 * Respons login/refresh/mfa-verify. Pada tahap terbatas (challenge/
 * enrollment) `access_token`/`refresh_token` null dan token tahapnya
 * ada di `challenge_token`/`enrollment_token` sesuai `token_purpose`.
 */
export const tokenResponseSchema = z.object({
  access_token: z.string().nullable(),
  refresh_token: z.string().nullable(),
  token_type: z.literal("Bearer"),
  expires_in_minutes: z.number().int().positive(),
  mfa_required: z.boolean(),
  token_purpose: z.enum(TOKEN_PURPOSES),
  challenge_token: z.string().nullable(),
  enrollment_token: z.string().nullable(),
  /** Dipertahankan untuk kompatibilitas Gate 0; challenge kini JWT di `challenge_token`. */
  mfa_challenge_id: z.string().nullable(),
  user: authUserSchema,
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** Respons enrollment TOTP: secret hanya dikembalikan sekali di sini. */
export const mfaEnrollResponseSchema = z.object({
  secret: z.string().min(1),
  otpauth_url: z.string().min(1),
  mfa_status: z.enum([
    "DISABLED",
    "PENDING_ENROLLMENT",
    "PENDING_VERIFICATION",
    "ENABLED",
  ]),
});
export type MfaEnrollResponse = z.infer<typeof mfaEnrollResponseSchema>;

export const mfaEnrollRequestSchema = z.object({
  device_name: z.string().max(128).optional(),
});
export type MfaEnrollRequest = z.infer<typeof mfaEnrollRequestSchema>;

/**
 * Verifikasi MFA: token terbatas dikirim sebagai Bearer (bukan body).
 * `otp_code` menerima kode TOTP 6 digit ATAU satu recovery code sekali
 * pakai (format bebas, dinormalisasi server).
 */
export const mfaVerifyRequestSchema = z.object({
  otp_code: z.string().trim().min(6).max(64),
});
export type MfaVerifyRequest = z.infer<typeof mfaVerifyRequestSchema>;

/** Respons verifikasi sukses: token penuh + recovery codes (sekali tampil, hanya saat enrollment selesai). */
export const mfaVerifyResponseSchema = tokenResponseSchema.extend({
  recovery_codes: z.array(z.string()).optional(),
});
export type MfaVerifyResponse = z.infer<typeof mfaVerifyResponseSchema>;

export const refreshRequestSchema = z.object({
  refresh_token: z.string().min(1).max(512),
  device_id: z.string().uuid().optional(),
});
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const logoutRequestSchema = z.object({
  refresh_token: z.string().max(512).optional(),
  device_id: z.string().uuid().optional(),
});
export type LogoutRequest = z.infer<typeof logoutRequestSchema>;

/** Status sesi/perangkat untuk sinyal remote wipe ke klien PWA (Prompt 1B). */
export const sessionStatusResponseSchema = z.object({
  user: authUserSchema,
  device_id: z.string().nullable(),
  device_status: z
    .enum(["ACTIVE", "REVOKED", "WIPE_PENDING", "WIPED"])
    .nullable(),
  wipe_required: z.boolean(),
});
export type SessionStatusResponse = z.infer<typeof sessionStatusResponseSchema>;

/** Parameter `POST /admin/devices/{id}/revoke` — `id` adalah device_id klien. */
export const revokeDeviceRequestSchema = z.object({
  device_id: z.string().uuid(),
  reason: z.string().max(500).optional(),
});
export type RevokeDeviceRequest = z.infer<typeof revokeDeviceRequestSchema>;

/** Respons pencabutan perangkat: semua refresh token perangkat ikut dicabut. */
export const revokeDeviceResponseSchema = z.object({
  device_id: z.string(),
  revoked_at: z.string().datetime({ offset: true }),
  refresh_tokens_revoked: z.number().int().min(0),
});
export type RevokeDeviceResponse = z.infer<typeof revokeDeviceResponseSchema>;

/** Respons pemicu remote wipe (admin DINKES). */
export const wipeTriggerResponseSchema = z.object({
  device_id: z.string(),
  status: z.enum(["WIPE_PENDING", "WIPED"]),
  wipe_required: z.boolean(),
  wipe_requested_at: z.string().datetime({ offset: true }).nullable(),
  refresh_tokens_revoked: z.number().int().min(0),
});
export type WipeTriggerResponse = z.infer<typeof wipeTriggerResponseSchema>;

/** Baris daftar perangkat untuk panel admin DINKES (GET /admin/devices). */
export const adminDeviceSummarySchema = z.object({
  device_id: z.string(),
  username: z.string(),
  role: z.enum(ROLES),
  status: z.enum(["ACTIVE", "REVOKED", "WIPE_PENDING", "WIPED"]),
  session_version: z.number().int().min(0),
  last_seen_at: z.string().datetime({ offset: true }).nullable(),
  wipe_requested_at: z.string().datetime({ offset: true }).nullable(),
  wipe_acked_at: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
});
export type AdminDeviceSummary = z.infer<typeof adminDeviceSummarySchema>;

/** Respons acknowledgement wipe dari perangkat (data lokal telah dihapus). */
export const wipeAckResponseSchema = z.object({
  device_id: z.string(),
  status: z.literal("WIPED"),
  wipe_acked_at: z.string().datetime({ offset: true }),
});
export type WipeAckResponse = z.infer<typeof wipeAckResponseSchema>;
