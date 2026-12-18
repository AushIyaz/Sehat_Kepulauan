import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Role, TokenPurpose } from "@sehatkepulauan/shared";
import { env } from "../../config/env.js";
import { ApiError } from "../../middleware/errorHandler.js";

/**
 * JWT HS256 manual dengan `node:crypto` (tanpa dependency baru):
 * header.payload.signature, signature HMAC-SHA256 base64url.
 */
export interface TokenClaims {
  sub: string;
  role: Role;
  purpose: TokenPurpose;
  mfaVerified: boolean;
  sid: string | null;
  did: string | null;
  dv: number;
  tv: number;
  jti: string;
  iat: number;
  exp: number;
}

const ROLES: readonly string[] = ["PUSKESMAS", "RS", "TRANSPORT", "DINKES"];
const PURPOSES: readonly string[] = ["ACCESS", "MFA_CHALLENGE", "MFA_ENROLLMENT"];

export function getJwtSecret(
  secret: string | undefined = env.JWT_SECRET,
): string {
  if (!secret || secret.length < 32) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "Konfigurasi JWT_SECRET belum lengkap (minimal 32 karakter).",
    );
  }
  return secret;
}

function base64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function signToken(options: {
  sub: string;
  role: Role;
  purpose: TokenPurpose;
  ttlMinutes: number;
  mfaVerified?: boolean;
  sid?: string | null;
  did?: string | null;
  dv?: number;
  tv?: number;
  secret?: string | undefined;
}): { token: string; jti: string; expiresAt: Date } {
  const secret = getJwtSecret(options.secret);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const jti = randomUUID();
  const claims: TokenClaims = {
    sub: options.sub,
    role: options.role,
    purpose: options.purpose,
    mfaVerified: options.mfaVerified ?? false,
    sid: options.sid ?? null,
    did: options.did ?? null,
    dv: options.dv ?? 0,
    tv: options.tv ?? 0,
    jti,
    iat: nowSeconds,
    exp: nowSeconds + Math.round(options.ttlMinutes * 60),
  };
  const header = base64urlJson({ alg: "HS256", typ: "JWT" });
  const payload = base64urlJson(claims);
  const signature = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return {
    token: `${header}.${payload}.${signature}`,
    jti,
    expiresAt: new Date(claims.exp * 1000),
  };
}

/**
 * Verifikasi signature + (kecuali `allowExpired`) expiry & bentuk claims.
 * Token tujuan khusus (challenge/enrollment) tetap terverifikasi di sini;
 * keputusan boleh/tidak mengakses endpoint ada di middleware tujuan.
 */
export function verifyToken(
  token: string,
  options: { secret?: string; allowExpired?: boolean } = {},
): TokenClaims {
  const secret = getJwtSecret(options.secret);
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new ApiError(401, "UNAUTHORIZED", "Token tidak valid.");
  }
  const [header, payload, signature] = parts as [string, string, string];
  const expected = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest();
  const given = Buffer.from(signature, "base64url");
  if (
    given.length !== expected.length ||
    !timingSafeEqual(given, expected)
  ) {
    throw new ApiError(401, "UNAUTHORIZED", "Token tidak valid.");
  }
  let claims: TokenClaims;
  try {
    claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as TokenClaims;
  } catch {
    throw new ApiError(401, "UNAUTHORIZED", "Token tidak valid.");
  }
  if (
    typeof claims.sub !== "string" ||
    !ROLES.includes(claims.role) ||
    !PURPOSES.includes(claims.purpose) ||
    typeof claims.jti !== "string" ||
    typeof claims.exp !== "number"
  ) {
    throw new ApiError(401, "UNAUTHORIZED", "Token tidak valid.");
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!options.allowExpired && claims.exp <= nowSeconds) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Token telah kedaluwarsa.",
    );
  }
  return claims;
}
