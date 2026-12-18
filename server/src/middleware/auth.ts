import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Role, TokenPurpose } from "@sehatkepulauan/shared";
import { ApiError } from "./errorHandler.js";
import { verifyToken, type TokenClaims } from "../modules/auth/token.js";
import {
  findDeviceByClientId,
  findUserById,
  type DeviceRow,
  type UserRow,
} from "../modules/auth/auth.repository.js";
import {
  getAuthConfig,
  isMfaRequiredForUser,
} from "../modules/auth/auth.service.js";
import { writeAudit } from "../modules/audit/audit.service.js";

/** Konteks pengguna terautentikasi yang valid di setiap request (F8). */
export interface AuthContext {
  userId: string;
  username: string;
  role: Role;
  facilityId: string | null;
  mfaEnabled: boolean;
  sid: string | null;
  /** device_id milik klien (bukan id baris `devices`). */
  did: string | null;
  dv: number;
  tv: number;
  jti: string;
  purpose: TokenPurpose;
  mfaVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthContext;
    }
  }
}

function buildContext(user: UserRow, claims: TokenClaims): AuthContext {
  return {
    userId: user.id,
    username: user.username,
    role: user.role,
    facilityId: user.facility_id,
    mfaEnabled: user.mfa_enabled,
    sid: claims.sid,
    did: claims.did,
    dv: claims.dv,
    tv: claims.tv,
    jti: claims.jti,
    purpose: claims.purpose,
    mfaVerified: claims.mfaVerified,
  };
}

function extractBearerToken(req: Request): string | null {
  const header = req.header("Authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token;
}

async function loadActiveUser(claims: TokenClaims): Promise<UserRow> {
  const user = await findUserById(claims.sub);
  if (!user || !user.is_active) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid.");
  }
  if (user.token_version !== claims.tv) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi telah dicabut. Silakan masuk kembali.");
  }
  if (user.role !== claims.role) {
    throw new ApiError(401, "UNAUTHORIZED", "Token tidak valid.");
  }
  return user;
}

async function assertDeviceUsable(
  claims: TokenClaims,
): Promise<DeviceRow | undefined> {
  if (!claims.did) return undefined;
  const device = await findDeviceByClientId(claims.did);
  if (!device) {
    throw new ApiError(401, "UNAUTHORIZED", "Perangkat sesi tidak ditemukan.");
  }
  if (device.status !== "ACTIVE") {
    throw new ApiError(
      403,
      "DEVICE_REVOKED",
      "Perangkat ini telah dicabut atau wajib dihapus.",
      {
        device_status: device.status,
        wipe_required:
          device.status === "WIPE_PENDING" || device.status === "WIPED",
      },
    );
  }
  if (device.session_version !== claims.dv) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi telah dicabut. Silakan masuk kembali.");
  }
  return device;
}

/**
 * Wajib token akses penuh yang valid: signature+TTL, user aktif,
 * versi token & sesi perangkat cocok, perangkat tidak
 * revoked/wipe_pending/wiped, dan `mfaVerified` bila role wajib MFA.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
    }
    const claims = verifyToken(token);
    if (claims.purpose !== "ACCESS") {
      throw new ApiError(401, "UNAUTHORIZED", "Token ini bukan token akses.");
    }
    const user = await loadActiveUser(claims);
    if (isMfaRequiredForUser(user, getAuthConfig()) && !claims.mfaVerified) {
      throw new ApiError(
        401,
        "MFA_REQUIRED",
        "Verifikasi MFA diperlukan untuk mengakses sumber ini.",
      );
    }
    await assertDeviceUsable(claims);
    req.authUser = buildContext(user, claims);
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Token terbatas (MFA_CHALLENGE/MFA_ENROLLMENT) untuk alur verifikasi
 * MFA saja — tidak pernah cukup untuk endpoint biasa.
 */
export function requireLimitedAuth(
  purposes: readonly TokenPurpose[],
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new ApiError(401, "UNAUTHORIZED", "Token terbatas diperlukan.");
      }
      const claims = verifyToken(token);
      if (!purposes.includes(claims.purpose)) {
        throw new ApiError(401, "UNAUTHORIZED", "Token tidak sesuai untuk alur ini.");
      }
      const user = await loadActiveUser(claims);
      await assertDeviceUsable(claims);
      req.authUser = buildContext(user, claims);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Khusus cek status sesi (sinyal wipeRequired): status perangkat
 * WIPE_PENDING/WIPED yang biasanya memblokir access dilaporkan sebagai
 * isi respons. Hardening 1B: token kedaluwarsa ditoleransi ≤ 7 hari
 * (signature tetap wajib diverifikasi) agar perangkat yang offline
 * >15 menit tetap bisa membaca sinyal wipe — endpoint ini hanya
 * mengembalikan status sesi itu sendiri, bukan data lain.
 */
export const requireAuthForSessionStatus: RequestHandler = async (
  req,
  _res,
  next,
) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
    }
    const claims = verifyToken(token, { allowExpired: true });
    const expiredSecondsAgo = Math.floor(Date.now() / 1000) - claims.exp;
    if (expiredSecondsAgo > 7 * 24 * 60 * 60) {
      throw new ApiError(401, "UNAUTHORIZED", "Token telah kedaluwarsa.");
    }
    if (claims.purpose !== "ACCESS") {
      throw new ApiError(401, "UNAUTHORIZED", "Token ini bukan token akses.");
    }
    const user = await loadActiveUser(claims);
    if (isMfaRequiredForUser(user, getAuthConfig()) && !claims.mfaVerified) {
      throw new ApiError(401, "MFA_REQUIRED", "Verifikasi MFA diperlukan.");
    }
    req.authUser = buildContext(user, claims);
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Khusus wipe-ack: bukti kepemilikan adalah token akses bertanda tangan
 * yang diterbitkan untuk perangkat itu. Kedaluwarsa ditoleransi terbatas
 * karena wipe dapat dilaporkan setelah token berakhir saat offline —
 * asumsi pra-DPIA yang dicatat untuk konfirmasi Prompt 1B.
 */
export const requireAuthForWipeAck: RequestHandler = async (req, _res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
    }
    const claims = verifyToken(token, { allowExpired: true });
    const expiredSecondsAgo =
      Math.floor(Date.now() / 1000) - claims.exp;
    if (expiredSecondsAgo > 7 * 24 * 60 * 60) {
      throw new ApiError(401, "UNAUTHORIZED", "Token telah kedaluwarsa.");
    }
    if (claims.purpose !== "ACCESS") {
      throw new ApiError(401, "UNAUTHORIZED", "Token ini bukan token akses.");
    }
    const user = await loadActiveUser(claims);
    req.authUser = buildContext(user, claims);
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * RBAC default-deny: hanya role terdaftar yang lolos; penolakan 403
 * WAJIB tercatat di `audit_logs` (tanpa data sensitif).
 */
export function requireRole(...allowedRoles: Role[]): RequestHandler {
  return async (req, _res, next) => {
    const auth = req.authUser;
    if (!auth) {
      next(new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan."));
      return;
    }
    if (!allowedRoles.includes(auth.role)) {
      await writeAudit({
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "RBAC_FORBIDDEN",
        entityType: "ROUTE",
        entityId: null,
        metadata: {
          method: req.method,
          path: `${req.baseUrl}${req.path}`,
          allowed_roles: [...allowedRoles],
        },
      }).catch(() => undefined);
      next(
        new ApiError(
          403,
          "FORBIDDEN",
          "Peran Anda tidak berhak mengakses sumber ini.",
        ),
      );
      return;
    }
    next();
  };
}
