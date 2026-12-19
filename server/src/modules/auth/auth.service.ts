import { randomBytes, randomUUID } from "node:crypto";
import type {
  AdminDeviceSummary,
  AuthUser,
  CursorPageQuery,
  LoginRequest,
  LogoutRequest,
  MfaEnrollResponse,
  RefreshRequest,
  RevokeDeviceResponse,
  Role,
  SessionStatusResponse,
  TokenResponse,
  WipeAckResponse,
  WipeTriggerResponse,
} from "@sehatkepulauan/shared";
import { env } from "../../config/env.js";
import { db } from "../../db/knex.js";
import { ApiError } from "../../middleware/errorHandler.js";
import { writeAudit } from "../audit/audit.service.js";
import type { DbTarget } from "../audit/audit.repository.js";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  sha256Hex,
  verifyPassword,
} from "./crypto.js";
import { signToken } from "./token.js";
import {
  buildOtpauthUrl,
  findTotpStep,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
} from "./totp.js";
import {
  authDb,
  consumeRecoveryCode,
  findDeviceByClientId,
  findDeviceById,
  findRefreshTokenByHash,
  findUnusedRecoveryCode,
  findUserById,
  findUserByUsername,
  insertDevice,
  insertRefreshToken,
  listDeviceRows,
  replaceUnusedRecoveryCodes,
  revokeRefreshTokensForDevice,
  revokeRefreshTokensForSid,
  updateDevice,
  updateUser,
  type DeviceRow,
  type MfaStatus,
  type RefreshTokenRow,
  type UserRow,
} from "./auth.repository.js";

/** Konfigurasi auth yang dapat di-override pada test (unit flag MFA). */
export interface AuthConfig {
  accessTokenTtlMinutes: number;
  refreshTokenTtlDays: number;
  mfaRequiredForPuskesmas: boolean;
  mfaRequiredForDinkes: boolean;
  jwtSecret?: string;
  mfaEncryptionKey?: string;
}

export function getAuthConfig(): AuthConfig {
  return {
    accessTokenTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    mfaRequiredForPuskesmas: env.MFA_REQUIRED_FOR_PUSKESMAS,
    mfaRequiredForDinkes: env.MFA_REQUIRED_FOR_DINKES,
    ...(env.JWT_SECRET !== undefined ? { jwtSecret: env.JWT_SECRET } : {}),
    ...(env.MFA_ENCRYPTION_KEY !== undefined
      ? { mfaEncryptionKey: env.MFA_ENCRYPTION_KEY }
      : {}),
  };
}

/**
 * MFA wajib: RS selalu (apa pun flag), user dengan `mfa_enabled`,
 * atau role-nya diwajibkan flag env PUSKESMAS/DINKES (DPIA A6).
 */
export function isMfaRequiredForUser(
  user: { role: Role; mfa_enabled: boolean },
  config: AuthConfig = getAuthConfig(),
): boolean {
  if (user.role === "RS") return true;
  if (user.mfa_enabled) return true;
  if (user.role === "PUSKESMAS") return config.mfaRequiredForPuskesmas;
  if (user.role === "DINKES") return config.mfaRequiredForDinkes;
  return false;
}

/** Status MFA efektif (kolom `mfa_status` + secret yang benar-benar usable). */
export function effectiveMfaStatus(user: UserRow): MfaStatus {
  if (user.mfa_status === "ENABLED") return "ENABLED";
  const secret = user.totp_secret_encrypted;
  const usableSecret =
    secret !== null && secret.startsWith("v1:");
  if (usableSecret) return "PENDING_VERIFICATION";
  if (user.mfa_status === "PENDING_ENROLLMENT" || user.mfa_enabled || user.role === "RS") {
    return "PENDING_ENROLLMENT";
  }
  return "DISABLED";
}

async function toAuthUser(
  user: UserRow,
  target: DbTarget = db,
): Promise<AuthUser> {
  let facilityType: AuthUser["facility_type"] = null;
  let facilityCode: string | null = null;
  if (user.facility_id) {
    const facility = await target("facilities")
      .where({ id: user.facility_id })
      .select("facility_type", "code")
      .first();
    facilityType =
      (facility?.facility_type as AuthUser["facility_type"]) ?? null;
    facilityCode = (facility?.code as string | undefined) ?? null;
  }
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    facility_id: user.facility_id,
    facility_type: facilityType,
    facility_code: facilityCode,
    mfa_enabled: user.mfa_enabled,
  };
}

function deviceRevokedError(device: DeviceRow): ApiError {
  return new ApiError(403, "DEVICE_REVOKED", "Perangkat ini telah dicabut atau wajib dihapus.", {
    device_status: device.status,
    wipe_required:
      device.status === "WIPE_PENDING" || device.status === "WIPED",
  });
}

/**
 * Pastikan perangkat (device_id klien) terdaftar & aktif untuk login.
 * Perangkat revoked/wipe_pending/wiped ditolak; pergantian pemilik
 * menaikkan session_version sehingga access token lama gugur.
 */
async function ensureActiveDevice(
  user: UserRow,
  input: { device_id?: string | undefined; device_name?: string | undefined },
  target: DbTarget,
): Promise<DeviceRow | null> {
  if (!input.device_id) return null;
  const legacyRevoked = await target("revoked_devices")
    .where({ device_id: input.device_id })
    .first();
  const existing = await findDeviceByClientId(input.device_id, target);
  if (!existing && legacyRevoked) {
    throw new ApiError(403, "DEVICE_REVOKED", "Perangkat ini telah dicabut.", {
      wipe_required: false,
    });
  }
  if (!existing) {
    return insertDevice(
      {
        device_id: input.device_id,
        user_id: user.id,
        display_name: input.device_name ?? null,
      },
      target,
    );
  }
  if (existing.status !== "ACTIVE") throw deviceRevokedError(existing);
  if (existing.user_id !== user.id) {
    const patch = {
      user_id: user.id,
      session_version: existing.session_version + 1,
      last_seen_at: new Date(),
      ...(input.device_name ? { display_name: input.device_name } : {}),
    };
    await updateDevice(existing.id, patch, target);
    return { ...existing, ...patch, display_name: patch.display_name ?? existing.display_name };
  }
  await updateDevice(
    existing.id,
    {
      last_seen_at: new Date(),
      ...(input.device_name ? { display_name: input.device_name } : {}),
    },
    target,
  );
  return existing;
}

/** Terbitkan pasangan access JWT (mfaVerified) + refresh token baru (sid baru). */
async function issueFullTokens(
  user: UserRow,
  device: DeviceRow | null,
  config: AuthConfig,
  target: DbTarget,
): Promise<TokenResponse> {
  const sid = randomUUID();
  const refreshPlain = randomBytes(32).toString("base64url");
  const refreshId = randomUUID();
  const expiresAt = new Date(
    Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  );
  await insertRefreshToken(
    {
      id: refreshId,
      user_id: user.id,
      device_id: device?.device_id ?? null,
      device_record_id: device?.id ?? null,
      sid,
      token_hash: sha256Hex(refreshPlain),
      expires_at: expiresAt,
    },
    target,
  );
  const access = signToken({
    sub: user.id,
    role: user.role,
    purpose: "ACCESS",
    ttlMinutes: config.accessTokenTtlMinutes,
    mfaVerified: true,
    sid,
    did: device?.device_id ?? null,
    dv: device?.session_version ?? 0,
    tv: user.token_version,
    secret: config.jwtSecret,
  });
  return {
    access_token: access.token,
    refresh_token: refreshPlain,
    token_type: "Bearer",
    expires_in_minutes: config.accessTokenTtlMinutes,
    mfa_required: false,
    token_purpose: "ACCESS",
    challenge_token: null,
    enrollment_token: null,
    mfa_challenge_id: null,
    user: await toAuthUser(user, target),
  };
}

function limitedTokenResponse(
  user: AuthUser,
  purpose: "MFA_CHALLENGE" | "MFA_ENROLLMENT",
  token: string,
  jti: string,
  ttlMinutes: number,
): TokenResponse {
  return {
    access_token: null,
    refresh_token: null,
    token_type: "Bearer",
    expires_in_minutes: ttlMinutes,
    mfa_required: true,
    token_purpose: purpose,
    challenge_token: purpose === "MFA_CHALLENGE" ? token : null,
    enrollment_token: purpose === "MFA_ENROLLMENT" ? token : null,
    mfa_challenge_id: purpose === "MFA_CHALLENGE" ? jti : null,
    user,
  };
}

export async function login(
  input: LoginRequest,
  config: AuthConfig = getAuthConfig(),
): Promise<TokenResponse> {
  const username = input.username.trim().toLowerCase();
  const user = await findUserByUsername(username);
  const passwordOk =
    user !== undefined &&
    user.is_active &&
    (await verifyPassword(input.password, user.password_hash));

  if (!user || !user.is_active || !passwordOk) {
    await writeAudit({
      actorUserId: user?.id ?? null,
      actorRole: user?.role ?? null,
      action: "LOGIN_FAILED",
      entityType: "USER",
      entityId: user?.id ?? null,
      metadata: { stage: "credentials" },
    }).catch(() => undefined);
    throw new ApiError(401, "UNAUTHORIZED", "Username atau password tidak valid.");
  }

  const mfaRequired = isMfaRequiredForUser(user, config);
  const authUser = await toAuthUser(user);

  if (!mfaRequired) {
    return authDb.transaction(async (trx) => {
      const device = await ensureActiveDevice(user, input, trx);
      const tokens = await issueFullTokens(user, device, config, trx);
      await writeAudit(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: "LOGIN_SUCCESS",
          entityType: "USER",
          entityId: user.id,
          metadata: { device_id: device?.device_id ?? null, mfa_required: false },
        },
        trx,
      );
      return tokens;
    });
  }

  // MFA wajib: perangkat dicek/didaftarkan dulu, lalu token terbatas.
  const device = await authDb.transaction(async (trx) =>
    ensureActiveDevice(user, input, trx),
  );
  if (effectiveMfaStatus(user) === "ENABLED") {
    const challenge = signToken({
      sub: user.id,
      role: user.role,
      purpose: "MFA_CHALLENGE",
      ttlMinutes: 5,
      mfaVerified: false,
      did: device?.device_id ?? null,
      dv: device?.session_version ?? 0,
      tv: user.token_version,
      secret: config.jwtSecret,
    });
    return limitedTokenResponse(authUser, "MFA_CHALLENGE", challenge.token, challenge.jti, 5);
  }
  const enrollment = signToken({
    sub: user.id,
    role: user.role,
    purpose: "MFA_ENROLLMENT",
    ttlMinutes: 10,
    mfaVerified: false,
    did: device?.device_id ?? null,
    dv: device?.session_version ?? 0,
    tv: user.token_version,
    secret: config.jwtSecret,
  });
  return limitedTokenResponse(authUser, "MFA_ENROLLMENT", enrollment.token, enrollment.jti, 10);
}

export async function enrollMfa(
  userId: string,
  did: string | null,
  config: AuthConfig = getAuthConfig(),
): Promise<MfaEnrollResponse> {
  const user = await findUserById(userId);
  if (!user || !user.is_active) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid.");
  }
  if (effectiveMfaStatus(user) === "ENABLED") {
    throw new ApiError(409, "CONFLICT", "MFA sudah aktif untuk pengguna ini.");
  }
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, config.mfaEncryptionKey);
  await updateUser(user.id, {
    totp_secret_encrypted: encrypted,
    mfa_status: "PENDING_VERIFICATION",
    mfa_last_verified_step: null,
  });
  await writeAudit({
    actorUserId: user.id,
    actorRole: user.role,
    action: "MFA_ENROLLMENT_STARTED",
    entityType: "USER",
    entityId: user.id,
    metadata: { device_id: did },
  });
  return {
    secret,
    otpauth_url: buildOtpauthUrl(user.username, secret),
    mfa_status: "PENDING_VERIFICATION",
  };
}

export interface MfaVerifyOutcome {
  tokens: TokenResponse;
  recoveryCodes?: string[];
}

export async function verifyMfa(
  userId: string,
  did: string | null,
  otpCode: string,
  config: AuthConfig = getAuthConfig(),
): Promise<MfaVerifyOutcome> {
  const user = await findUserById(userId);
  if (!user || !user.is_active) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid.");
  }
  const code = otpCode.trim();
  const fail = async (reason: string): Promise<never> => {
    await writeAudit({
      actorUserId: user.id,
      actorRole: user.role,
      action: "MFA_FAILED",
      entityType: "USER",
      entityId: user.id,
      metadata: { device_id: did, reason },
    }).catch(() => undefined);
    throw new ApiError(401, "UNAUTHORIZED", "Kode MFA tidak valid atau sudah pernah dipakai.");
  };

  const storedSecret = user.totp_secret_encrypted;
  if (!storedSecret || !storedSecret.startsWith("v1:")) {
    return fail("enrollment_required");
  }
  let secret: string;
  try {
    secret = decryptTotpSecret(storedSecret, config.mfaEncryptionKey);
  } catch {
    return fail("secret_undecryptable");
  }

  const lastStep =
    user.mfa_last_verified_step === null
      ? null
      : Number(user.mfa_last_verified_step);
  let method: "totp" | "recovery" | null = null;
  let matchedStep: number | null = null;
  let recoveryRecordId: string | null = null;

  if (/^[0-9]{6}$/.test(code)) {
    matchedStep = findTotpStep(secret, code);
    if (matchedStep !== null && (lastStep === null || matchedStep > lastStep)) {
      method = "totp";
    } else if (matchedStep !== null) {
      return fail("replay_detected");
    }
  }
  if (method === null) {
    const hash = sha256Hex(`${user.id}:${normalizeRecoveryCode(code)}`);
    const record = await findUnusedRecoveryCode(user.id, hash);
    if (record) {
      method = "recovery";
      recoveryRecordId = record.id;
    }
  }
  if (method === null) return fail("invalid_code");

  const completingEnrollment = effectiveMfaStatus(user) !== "ENABLED";
  let recoveryCodes: string[] | undefined;
  let replayed = false;

  const tokens = await authDb.transaction(async (trx) => {
    if (method === "totp") {
      // Update kondisional: hanya menang bila step masih lebih baru.
      const updated = await trx("users")
        .where({ id: user.id })
        .where((builder) => {
          builder.whereNull("mfa_last_verified_step");
          if (lastStep !== null) {
            builder.orWhere("mfa_last_verified_step", "<", matchedStep as number);
          }
        })
        .update({ mfa_last_verified_step: matchedStep });
      if (updated === 0) {
        replayed = true;
        return null;
      }
    } else if (recoveryRecordId) {
      await consumeRecoveryCode(recoveryRecordId, trx);
    }

    const patch: Record<string, unknown> = {
      mfa_verified_at: new Date(),
    };
    if (completingEnrollment) {
      recoveryCodes = generateRecoveryCodes(8);
      patch.mfa_status = "ENABLED";
      patch.mfa_enabled = true;
      patch.mfa_enrolled_at = new Date();
    }
    await updateUser(user.id, patch, trx);
    if (recoveryCodes) {
      await replaceUnusedRecoveryCodes(
        user.id,
        recoveryCodes.map((c) => sha256Hex(`${user.id}:${normalizeRecoveryCode(c)}`)),
        trx,
      );
    }

    const freshUser = (await findUserById(user.id, trx)) as UserRow;
    const device = did ? await findDeviceByClientId(did, trx) : undefined;
    if (device && device.status !== "ACTIVE") throw deviceRevokedError(device);
    const issued = await issueFullTokens(freshUser, device ?? null, config, trx);
    const base = {
      actorUserId: user.id,
      actorRole: user.role,
      entityType: "USER" as const,
      entityId: user.id,
      metadata: { device_id: did, method },
    };
    if (completingEnrollment) {
      await writeAudit({ ...base, action: "MFA_ENROLLED" }, trx);
    }
    await writeAudit({ ...base, action: "MFA_VERIFIED" }, trx);
    await writeAudit({ ...base, action: "LOGIN_SUCCESS" }, trx);
    return issued;
  });

  if (replayed || tokens === null) return fail("replay_detected");
  return {
    tokens,
    ...(recoveryCodes ? { recoveryCodes } : {}),
  };
}

export async function refreshTokens(
  input: RefreshRequest,
  config: AuthConfig = getAuthConfig(),
): Promise<TokenResponse> {
  const presentedHash = sha256Hex(input.refresh_token);
  type Outcome =
    | { kind: "ok"; tokens: TokenResponse }
    | { kind: "not_found" }
    | { kind: "expired"; userId: string; role: Role }
    | { kind: "device_revoked"; device: DeviceRow }
    | { kind: "reuse" };

  const outcome = await authDb.transaction(
    async (trx): Promise<Outcome> => {
      const row: RefreshTokenRow | undefined = await findRefreshTokenByHash(
        presentedHash,
        trx,
        true,
      );
      if (!row) return { kind: "not_found" };

      const device = row.device_record_id
        ? await findDeviceById(row.device_record_id, trx)
        : row.device_id
          ? await findDeviceByClientId(row.device_id, trx)
          : undefined;

      if (device && device.status !== "ACTIVE") {
        return { kind: "device_revoked", device };
      }

      const user = await findUserById(row.user_id, trx);
      if (!user || !user.is_active) return { kind: "not_found" };

      if (row.revoked_at !== null) {
        // Reuse token yang sudah dicabut/dipakai: cabut seluruh sesi.
        const sid = row.sid ?? row.id;
        await revokeRefreshTokensForSid(sid, trx);
        if (device) {
          await updateDevice(
            device.id,
            { session_version: device.session_version + 1 },
            trx,
          );
        }
        await writeAudit(
          {
            actorUserId: user.id,
            actorRole: user.role,
            action: "REFRESH_TOKEN_REUSE",
            entityType: "SESSION",
            entityId: sid,
            metadata: { device_id: row.device_id },
          },
          trx,
        );
        return { kind: "reuse" };
      }

      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return { kind: "expired", userId: user.id, role: user.role };
      }

      // Rotasi: cabut token lama, terbitkan sid yang sama.
      const sid = row.sid ?? row.id;
      const refreshPlain = randomBytes(32).toString("base64url");
      const newId = randomUUID();
      // Baris baru harus ada dulu: replaced_by_id adalah FK ke refresh_tokens.
      await insertRefreshToken(
        {
          id: newId,
          user_id: user.id,
          device_id: row.device_id,
          device_record_id: row.device_record_id,
          sid,
          token_hash: sha256Hex(refreshPlain),
          expires_at: new Date(
            Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
          ),
        },
        trx,
      );
      await trx("refresh_tokens")
        .where({ id: row.id })
        .update({ revoked_at: new Date(), replaced_by_id: newId });
      const access = signToken({
        sub: user.id,
        role: user.role,
        purpose: "ACCESS",
        ttlMinutes: config.accessTokenTtlMinutes,
        mfaVerified: true,
        sid,
        did: device?.device_id ?? row.device_id,
        dv: device?.session_version ?? 0,
        tv: user.token_version,
        secret: config.jwtSecret,
      });
      return {
        kind: "ok",
        tokens: {
          access_token: access.token,
          refresh_token: refreshPlain,
          token_type: "Bearer",
          expires_in_minutes: config.accessTokenTtlMinutes,
          mfa_required: false,
          token_purpose: "ACCESS",
          challenge_token: null,
          enrollment_token: null,
          mfa_challenge_id: null,
          user: await toAuthUser(user, trx),
        },
      };
    },
  );

  if (outcome.kind === "ok") return outcome.tokens;
  if (outcome.kind === "device_revoked") throw deviceRevokedError(outcome.device);
  if (outcome.kind === "expired") {
    await writeAudit({
      actorUserId: outcome.userId,
      actorRole: outcome.role,
      action: "LOGIN_FAILED",
      entityType: "SESSION",
      entityId: null,
      metadata: { stage: "refresh_expired" },
    }).catch(() => undefined);
  }
  if (outcome.kind === "not_found") {
    await writeAudit({
      actorUserId: null,
      actorRole: null,
      action: "LOGIN_FAILED",
      entityType: "SESSION",
      entityId: null,
      metadata: { stage: "refresh_not_found" },
    }).catch(() => undefined);
  }
  throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid atau telah berakhir.");
}

export async function logout(
  auth: { userId: string; role: Role; did: string | null; sid: string | null },
  input: LogoutRequest,
): Promise<{ logged_out: true }> {
  await authDb.transaction(async (trx) => {
    let revoked = 0;
    const deviceId = input.device_id ?? auth.did;
    if (input.refresh_token) {
      const row = await findRefreshTokenByHash(
        sha256Hex(input.refresh_token),
        trx,
      );
      if (row && row.user_id === auth.userId && row.revoked_at === null) {
        await trx("refresh_tokens")
          .where({ id: row.id })
          .update({ revoked_at: new Date() });
        revoked += 1;
      }
    }
    if (deviceId) {
      revoked += await revokeRefreshTokensForDevice(deviceId, trx);
      const device = await findDeviceByClientId(deviceId, trx);
      if (device && device.user_id === auth.userId) {
        await updateDevice(
          device.id,
          { session_version: device.session_version + 1 },
          trx,
        );
      }
    } else if (auth.sid) {
      revoked += await revokeRefreshTokensForSid(auth.sid, trx);
    }
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "LOGOUT",
        entityType: "SESSION",
        entityId: auth.sid,
        metadata: { device_id: deviceId, refresh_tokens_revoked: revoked },
      },
      trx,
    );
  });
  return { logged_out: true };
}

export async function revokeDevice(
  actor: { userId: string; role: Role },
  deviceId: string,
  reason?: string,
): Promise<RevokeDeviceResponse> {
  return authDb.transaction(async (trx) => {
    const device = await findDeviceByClientId(deviceId, trx);
    if (!device) {
      throw new ApiError(404, "NOT_FOUND", "Perangkat tidak ditemukan.");
    }
    const revokedCount = await revokeRefreshTokensForDevice(deviceId, trx);
    const now = new Date();
    await updateDevice(
      device.id,
      {
        status: "REVOKED",
        revoke_reason: reason ?? null,
        session_version: device.session_version + 1,
      },
      trx,
    );
    await trx("revoked_devices")
      .insert({
        device_id: deviceId,
        user_id: device.user_id,
        reason: reason ?? null,
        revoked_at: now,
      })
      .onConflict("device_id")
      .ignore();
    await writeAudit(
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "DEVICE_REVOKED",
        entityType: "DEVICE",
        entityId: deviceId,
        metadata: { device_user_id: device.user_id, refresh_tokens_revoked: revokedCount },
      },
      trx,
    );
    return {
      device_id: deviceId,
      revoked_at: now.toISOString(),
      refresh_tokens_revoked: revokedCount,
    };
  });
}

export async function triggerRemoteWipe(
  actor: { userId: string; role: Role },
  deviceId: string,
): Promise<WipeTriggerResponse> {
  return authDb.transaction(async (trx) => {
    const device = await findDeviceByClientId(deviceId, trx);
    if (!device) {
      throw new ApiError(404, "NOT_FOUND", "Perangkat tidak ditemukan.");
    }
    if (device.status === "WIPED") {
      return {
        device_id: deviceId,
        status: "WIPED" as const,
        wipe_required: true,
        wipe_requested_at: device.wipe_requested_at
          ? new Date(device.wipe_requested_at).toISOString()
          : null,
        refresh_tokens_revoked: 0,
      };
    }
    const revokedCount = await revokeRefreshTokensForDevice(deviceId, trx);
    const now = new Date();
    await updateDevice(
      device.id,
      {
        status: "WIPE_PENDING",
        wipe_requested_at: now,
        session_version: device.session_version + 1,
      },
      trx,
    );
    await writeAudit(
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "WIPE_REQUESTED",
        entityType: "DEVICE",
        entityId: deviceId,
        metadata: {
          device_user_id: device.user_id,
          refresh_tokens_revoked: revokedCount,
        },
      },
      trx,
    );
    return {
      device_id: deviceId,
      status: "WIPE_PENDING" as const,
      wipe_required: true,
      wipe_requested_at: now.toISOString(),
      refresh_tokens_revoked: revokedCount,
    };
  });
}

export async function acknowledgeWipe(
  auth: { userId: string; role: Role; did: string | null },
  deviceId: string,
): Promise<WipeAckResponse> {
  if (auth.did !== deviceId) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Perangkat tidak cocok dengan sesi pengirim acknowledgement.",
    );
  }
  return authDb.transaction(async (trx) => {
    const device = await findDeviceByClientId(deviceId, trx);
    if (!device) {
      throw new ApiError(404, "NOT_FOUND", "Perangkat tidak ditemukan.");
    }
    if (device.user_id !== auth.userId) {
      throw new ApiError(403, "FORBIDDEN", "Perangkat bukan milik sesi ini.");
    }
    if (device.status === "WIPED") {
      return {
        device_id: deviceId,
        status: "WIPED" as const,
        wipe_acked_at: device.wipe_acked_at
          ? new Date(device.wipe_acked_at).toISOString()
          : new Date().toISOString(),
      };
    }
    if (device.status !== "WIPE_PENDING") {
      throw new ApiError(
        409,
        "CONFLICT",
        "Remote wipe belum diminta untuk perangkat ini.",
      );
    }
    const now = new Date();
    await updateDevice(device.id, { status: "WIPED", wipe_acked_at: now }, trx);
    await writeAudit(
      {
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: "WIPE_ACKED",
        entityType: "DEVICE",
        entityId: deviceId,
        metadata: { device_id: deviceId },
      },
      trx,
    );
    return {
      device_id: deviceId,
      status: "WIPED" as const,
      wipe_acked_at: now.toISOString(),
    };
  });
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Daftar perangkat untuk admin DINKES (panel manajemen perangkat 1B). */
export async function listAdminDevices(query: CursorPageQuery): Promise<{
  data: AdminDeviceSummary[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  let cursor: { createdAt: string; deviceId: string } | undefined;
  if (query.cursor) {
    try {
      const parsed = JSON.parse(
        Buffer.from(query.cursor, "base64url").toString("utf8"),
      ) as { createdAt?: unknown; deviceId?: unknown };
      if (typeof parsed.createdAt === "string" && typeof parsed.deviceId === "string") {
        cursor = { createdAt: parsed.createdAt, deviceId: parsed.deviceId };
      }
    } catch {
      cursor = undefined;
    }
  }
  const rows = await listDeviceRows({ cursor, limit: query.limit });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map((row) => ({
      device_id: row.device_id,
      username: row.username,
      role: row.role,
      status: row.status,
      session_version: row.session_version,
      last_seen_at: toIso(row.last_seen_at),
      wipe_requested_at: toIso(row.wipe_requested_at),
      wipe_acked_at: toIso(row.wipe_acked_at),
      created_at: toIso(row.created_at) as string,
    })),
    pagination: {
      nextCursor:
        hasMore && last
          ? Buffer.from(
              JSON.stringify({
                createdAt: toIso(last.created_at),
                deviceId: last.device_id,
              }),
              "utf8",
            ).toString("base64url")
          : null,
      hasMore,
      limit: query.limit,
    },
  };
}

export async function getSessionStatus(auth: {
  userId: string;
  did: string | null;
}): Promise<SessionStatusResponse> {
  const user = await findUserById(auth.userId);
  if (!user || !user.is_active) {
    throw new ApiError(401, "UNAUTHORIZED", "Sesi tidak valid.");
  }
  const device = auth.did
    ? await findDeviceByClientId(auth.did)
    : undefined;
  return {
    user: await toAuthUser(user),
    device_id: auth.did,
    device_status: device?.status ?? null,
    wipe_required:
      device?.status === "WIPE_PENDING" || device?.status === "WIPED",
  };
}
