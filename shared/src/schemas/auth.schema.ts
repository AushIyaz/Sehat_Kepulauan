import { z } from "zod";
import { FACILITY_TYPES, ROLES } from "../enums.js";

/**
 * Kontrak auth Gate 0 (schema saja — service auth Iterasi 1 menyusul).
 * Default sesi pra-DPIA (ADR-001): access JWT 15 menit, refresh token
 * 7 hari dan revocable di server, idle lock klien 15 menit.
 * MFA berbasis flag per user/role: wajib untuk RS; PUSKESMAS/DINKES
 * configurable lewat seed/env menunggu keputusan DPIA A6.
 */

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
  mfa_enabled: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/**
 * Respons login/refresh/mfa-verify. Bila `mfa_required` true, token belum
 * diterbitkan dan klien wajib memanggil `POST /auth/mfa/verify` dengan
 * `mfa_challenge_id`.
 */
export const tokenResponseSchema = z.object({
  access_token: z.string().nullable(),
  refresh_token: z.string().nullable(),
  token_type: z.literal("Bearer"),
  expires_in_minutes: z.number().int().positive(),
  mfa_required: z.boolean(),
  mfa_challenge_id: z.string().nullable(),
  user: authUserSchema,
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

export const mfaVerifyRequestSchema = z.object({
  mfa_challenge_id: z.string().min(1).max(128),
  /** Kode TOTP 6 digit dari aplikasi authenticator pengguna. */
  otp_code: z
    .string()
    .regex(/^[0-9]{6}$/, "Kode TOTP harus berupa 6 digit angka."),
  device_id: z.string().uuid().optional(),
});
export type MfaVerifyRequest = z.infer<typeof mfaVerifyRequestSchema>;

export const refreshRequestSchema = z.object({
  refresh_token: z.string().min(1).max(512),
});
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const logoutRequestSchema = z.object({
  refresh_token: z.string().max(512).optional(),
  device_id: z.string().uuid().optional(),
});
export type LogoutRequest = z.infer<typeof logoutRequestSchema>;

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
