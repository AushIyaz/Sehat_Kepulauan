import type { Knex } from "knex";
import type { Role } from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";
import type { DbTarget } from "../audit/audit.repository.js";

export type MfaStatus =
  | "DISABLED"
  | "PENDING_ENROLLMENT"
  | "PENDING_VERIFICATION"
  | "ENABLED";

export type DeviceStatus = "ACTIVE" | "REVOKED" | "WIPE_PENDING" | "WIPED";

export interface UserRow {
  id: string;
  facility_id: string | null;
  role: Role;
  username: string;
  password_hash: string;
  mfa_enabled: boolean;
  totp_secret_encrypted: string | null;
  mfa_status: MfaStatus;
  mfa_last_verified_step: string | number | null;
  mfa_verified_at: Date | string | null;
  mfa_enrolled_at: Date | string | null;
  token_version: number;
  name: string;
  external_id: string | null;
  is_active: boolean;
}

export interface DeviceRow {
  id: string;
  device_id: string;
  user_id: string;
  display_name: string | null;
  status: DeviceStatus;
  session_version: number;
  revoke_reason: string | null;
  wipe_requested_at: Date | string | null;
  wipe_acked_at: Date | string | null;
  last_seen_at: Date | string | null;
}

export interface RefreshTokenRow {
  id: string;
  user_id: string;
  device_id: string | null;
  device_record_id: string | null;
  sid: string | null;
  token_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  replaced_by_id: string | null;
}

const USER_COLUMNS = [
  "id", "facility_id", "role", "username", "password_hash",
  "mfa_enabled", "totp_secret_encrypted", "mfa_status",
  "mfa_last_verified_step", "mfa_verified_at", "mfa_enrolled_at",
  "token_version", "name", "external_id", "is_active",
] as const;

export async function findUserByUsername(
  username: string,
  target: DbTarget = db,
): Promise<UserRow | undefined> {
  return target("users")
    .select(...USER_COLUMNS)
    .where({ username })
    .first() as Promise<UserRow | undefined>;
}

export async function findUserById(
  id: string,
  target: DbTarget = db,
): Promise<UserRow | undefined> {
  return target("users")
    .select(...USER_COLUMNS)
    .where({ id })
    .first() as Promise<UserRow | undefined>;
}

export async function updateUser(
  id: string,
  patch: Record<string, unknown>,
  target: DbTarget = db,
): Promise<void> {
  await target("users").where({ id }).update(patch);
}

export async function findDeviceByClientId(
  deviceId: string,
  target: DbTarget = db,
): Promise<DeviceRow | undefined> {
  return target("devices")
    .where({ device_id: deviceId })
    .first() as Promise<DeviceRow | undefined>;
}

export async function findDeviceById(
  id: string,
  target: DbTarget = db,
): Promise<DeviceRow | undefined> {
  return target("devices").where({ id }).first() as Promise<DeviceRow | undefined>;
}

export async function insertDevice(
  row: {
    device_id: string;
    user_id: string;
    display_name?: string | null;
  },
  target: DbTarget = db,
): Promise<DeviceRow> {
  const [inserted] = await target("devices")
    .insert({
      device_id: row.device_id,
      user_id: row.user_id,
      display_name: row.display_name ?? null,
      status: "ACTIVE",
      last_seen_at: new Date(),
    })
    .returning("*");
  return inserted as DeviceRow;
}

export async function updateDevice(
  id: string,
  patch: Record<string, unknown>,
  target: DbTarget = db,
): Promise<void> {
  await target("devices")
    .where({ id })
    .update({ ...patch, updated_at: new Date() });
}

export async function insertRefreshToken(
  row: {
    id: string;
    user_id: string;
    device_id: string | null;
    device_record_id: string | null;
    sid: string;
    token_hash: string;
    expires_at: Date;
  },
  target: DbTarget = db,
): Promise<void> {
  await target("refresh_tokens").insert(row);
}

export async function findRefreshTokenByHash(
  tokenHash: string,
  target: DbTarget = db,
  lockForUpdate = false,
): Promise<RefreshTokenRow | undefined> {
  const query = target("refresh_tokens").where({ token_hash: tokenHash });
  if (lockForUpdate) query.forUpdate();
  return query.first() as Promise<RefreshTokenRow | undefined>;
}

/** Cabut semua refresh token aktif milik satu keluarga sesi (sid). */
export async function revokeRefreshTokensForSid(
  sid: string,
  target: DbTarget = db,
): Promise<number> {
  return target("refresh_tokens")
    .where({ sid })
    .whereNull("revoked_at")
    .update({ revoked_at: new Date() });
}

/** Cabut semua refresh token aktif perangkat (client device_id). */
export async function revokeRefreshTokensForDevice(
  deviceId: string,
  target: DbTarget = db,
): Promise<number> {
  return target("refresh_tokens")
    .where({ device_id: deviceId })
    .whereNull("revoked_at")
    .update({ revoked_at: new Date() });
}

export async function replaceUnusedRecoveryCodes(
  userId: string,
  hashes: string[],
  target: DbTarget = db,
): Promise<void> {
  await target("mfa_recovery_codes")
    .where({ user_id: userId })
    .whereNull("used_at")
    .delete();
  if (hashes.length > 0) {
    await target("mfa_recovery_codes").insert(
      hashes.map((code_hash) => ({ user_id: userId, code_hash })),
    );
  }
}

export async function findUnusedRecoveryCode(
  userId: string,
  codeHash: string,
  target: DbTarget = db,
): Promise<{ id: string } | undefined> {
  return target("mfa_recovery_codes")
    .where({ user_id: userId, code_hash: codeHash })
    .whereNull("used_at")
    .first("id") as Promise<{ id: string } | undefined>;
}

export async function consumeRecoveryCode(
  id: string,
  target: DbTarget = db,
): Promise<void> {
  await target("mfa_recovery_codes")
    .where({ id })
    .update({ used_at: new Date() });
}

export interface AdminDeviceRow {
  device_id: string;
  username: string;
  role: Role;
  status: DeviceStatus;
  session_version: number;
  last_seen_at: Date | string | null;
  wipe_requested_at: Date | string | null;
  wipe_acked_at: Date | string | null;
  created_at: Date | string;
}

/** Daftar perangkat untuk panel admin DINKES (join pemiliknya). */
export async function listDeviceRows(options: {
  cursor?: { createdAt: string; deviceId: string } | undefined;
  limit: number;
}): Promise<AdminDeviceRow[]> {
  const query = db("devices as d")
    .join("users as u", "u.id", "d.user_id")
    .select(
      "d.device_id",
      "u.username",
      "u.role",
      "d.status",
      "d.session_version",
      "d.last_seen_at",
      "d.wipe_requested_at",
      "d.wipe_acked_at",
      "d.created_at",
    )
    .orderBy("d.created_at", "desc")
    .orderBy("d.device_id", "desc")
    .limit(options.limit + 1);
  if (options.cursor) {
    query.whereRaw("(d.created_at, d.device_id) < (?, ?)", [
      options.cursor.createdAt,
      options.cursor.deviceId,
    ]);
  }
  return (await query) as AdminDeviceRow[];
}

/** Instance db bersama (untuk transaksi dari service). */
export const authDb: Knex = db;
