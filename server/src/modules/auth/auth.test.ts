import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Express } from "express";
import knex, { type Knex } from "knex";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { env as baseEnv } from "../../config/env.js";
import { hashPassword } from "./crypto.js";
import { currentTotpCode } from "./totp.js";

/**
 * Uji integrasi F8 terhadap PostgreSQL dengan DATABASE UJI terpisah:
 * dibuat (`sehat_f8_test_*`) dari server yang sama dengan DATABASE_URL
 * aktif, di-migrate dari nol, lalu di-DROP setelah selesai — seed dev
 * tidak pernah disentuh. Bila PostgreSQL tidak terjangkau, seluruh
 * suite ini dilewati secara eksplisit (`dbAvailable = false`).
 */

let app: Express;
let testDb: Knex;
let baseDb: Knex;
let dbAvailable = false;
let testDbName = "";
const issuedSecrets: string[] = [];

interface TestUser {
  id: string;
  username: string;
  password: string;
  role: string;
}

const users: Record<string, TestUser> = {};

function baseConnection(): NonNullable<Knex.Config["connection"]> {
  return baseEnv.DATABASE_URL
    ? baseEnv.DATABASE_URL
    : {
        host: baseEnv.PGHOST,
        port: baseEnv.PGPORT,
        user: baseEnv.PGUSER,
        password: baseEnv.PGPASSWORD,
        database: baseEnv.PGDATABASE,
      };
}

function testDatabaseUrl(): string {
  if (baseEnv.DATABASE_URL) {
    const url = new URL(baseEnv.DATABASE_URL);
    url.pathname = `/${testDbName}`;
    return url.toString();
  }
  const password = encodeURIComponent(baseEnv.PGPASSWORD);
  return `postgres://${baseEnv.PGUSER}:${password}@${baseEnv.PGHOST}:${baseEnv.PGPORT}/${testDbName}`;
}

async function createUser(
  key: string,
  role: TestUser["role"],
  options: { mfaEnabled?: boolean } = {},
): Promise<TestUser> {
  const password = randomBytes(18).toString("hex");
  issuedSecrets.push(password);
  const username = `f8_${key}_${randomBytes(3).toString("hex")}`;
  const mfaEnabled = options.mfaEnabled ?? role === "RS";
  const [row] = await testDb("users")
    .insert({
      username,
      password_hash: await hashPassword(password),
      role,
      name: `Pengguna Uji ${role} ${key}`,
      mfa_enabled: mfaEnabled,
      mfa_status: mfaEnabled ? "PENDING_ENROLLMENT" : "DISABLED",
    })
    .returning(["id", "username"]);
  const user: TestUser = { id: row.id, username: row.username, password, role };
  users[key] = user;
  return user;
}

function idemKey(): string {
  return randomUUID();
}

async function call(
  method: "get" | "post",
  path: string,
  options: {
    token?: string;
    body?: unknown;
    idempotencyKey?: string | null;
  } = {},
) {
  let req = request(app)[method](path);
  if (options.token) req = req.set("Authorization", `Bearer ${options.token}`);
  if (options.idempotencyKey !== null) {
    req = req.set("Idempotency-Key", options.idempotencyKey ?? idemKey());
  }
  if (options.body !== undefined) req = req.send(options.body as object);
  return req;
}

async function login(
  user: TestUser,
  deviceId?: string,
): Promise<any> {
  const res = await call("post", "/api/v1/auth/login", {
    body: {
      username: user.username,
      password: user.password,
      ...(deviceId ? { device_id: deviceId } : {}),
    },
  });
  expect(res.status).toBe(200);
  return res.body.data;
}

async function enrollAndVerify(
  user: TestUser,
  deviceId: string,
): Promise<{ access: string; refresh: string; secret: string; recoveryCodes: string[] }> {
  const loginData = await login(user, deviceId);
  expect(loginData.token_purpose).toBe("MFA_ENROLLMENT");
  expect(loginData.access_token).toBeNull();
  const enrollRes = await call("post", "/api/v1/auth/mfa/enroll", {
    token: loginData.enrollment_token,
    body: {},
  });
  expect(enrollRes.status).toBe(200);
  const secret = enrollRes.body.data.secret as string;
  issuedSecrets.push(secret);
  const code = currentTotpCode(secret);
  const verifyRes = await call("post", "/api/v1/auth/mfa/verify", {
    token: loginData.enrollment_token,
    body: { otp_code: code },
  });
  expect(verifyRes.status).toBe(200);
  expect(verifyRes.body.data.token_purpose).toBe("ACCESS");
  expect(verifyRes.body.data.access_token).toBeTruthy();
  return {
    access: verifyRes.body.data.access_token,
    refresh: verifyRes.body.data.refresh_token,
    secret,
    recoveryCodes: verifyRes.body.data.recovery_codes ?? [],
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
  );
}

beforeAll(async () => {
  baseDb = knex({ client: "pg", connection: baseConnection() });
  try {
    await baseDb.raw("SELECT 1");
    dbAvailable = true;
  } catch {
    await baseDb.destroy().catch(() => undefined);
    dbAvailable = false;
    return;
  }

  testDbName = `sehat_f8_test_${randomBytes(4).toString("hex")}`;
  await baseDb.raw(`CREATE DATABASE "${testDbName}"`);

  const testUrl = testDatabaseUrl();
  process.env.DATABASE_URL = testUrl;
  process.env.JWT_SECRET = randomBytes(48).toString("base64url");
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  process.env.DPIA_APPROVED = "false";
  process.env.MFA_REQUIRED_FOR_PUSKESMAS = "false";
  process.env.MFA_REQUIRED_FOR_DINKES = "false";
  process.env.ACCESS_TOKEN_TTL_MINUTES = "15";
  process.env.REFRESH_TOKEN_TTL_DAYS = "7";

  // Reset registry agar env.ts ter-parse ulang dengan DATABASE_URL uji.
  vi.resetModules();
  const appModule = await import("../../app.js");
  app = appModule.createApp();
  const knexModule = await import("../../db/knex.js");
  testDb = knexModule.db;
  const migrationsDir = fileURLToPath(new URL("../../db/migrations/", import.meta.url));
  await testDb.migrate.latest({ directory: migrationsDir });

  // Data minimal untuk assignments: 1 pasien + 2 rujukan (dari kode fasilitas).
  const [facilityA] = await testDb("facilities")
    .insert({ code: "PKM-TST-01", name: "Puskesmas Uji", facility_type: "PUSKESMAS", island: "Pulau Uji" })
    .returning(["id"]);
  const [facilityB] = await testDb("facilities")
    .insert({ code: "RSU-TST-01", name: "RS Uji", facility_type: "RS", island: "Pulau Uji" })
    .returning(["id"]);
  const patientId = "20000000-0000-4000-8000-0000000000aa";
  await testDb("patients").insert({
    id: patientId,
    synthetic_code: "SYN-TST-0001",
    display_name: "Pasien Uji F8",
    age_years: 40,
    sex: "P",
  });
  await testDb("referrals").insert([
    {
      id: "a1111111-1111-4111-8111-1111111111aa",
      referral_code: "REF-TST-0001",
      patient_id: patientId,
      from_facility_id: facilityA.id,
      to_facility_id: facilityB.id,
      status: "SENT",
      urgency: "RUTIN",
      chief_complaint: "Keluhan klinis rahasia uji (tidak boleh bocor ke TRANSPORT)",
      decision_at_device: new Date("2026-01-01T08:00:00+09:00"),
      received_at_server: new Date("2026-01-01T09:00:00+09:00"),
    },
    {
      id: "a2222222-2222-4222-8222-2222222222aa",
      referral_code: "REF-TST-0002",
      patient_id: patientId,
      from_facility_id: facilityA.id,
      to_facility_id: facilityB.id,
      status: "IN_TRANSIT",
      urgency: "MENDESAK",
      weather_code: "HIGH_WAVE_BMKG",
      decision_at_device: new Date("2026-01-02T08:00:00+09:00"),
      received_at_server: new Date("2026-01-02T09:00:00+09:00"),
    },
  ]);
}, 120_000);

afterAll(async () => {
  if (!dbAvailable) return;
  await testDb?.destroy().catch(() => undefined);
  await baseDb.raw(`DROP DATABASE IF EXISTS "${testDbName}"`).catch(() => undefined);
  await baseDb.destroy().catch(() => undefined);
});

describe("F8 — MFA TOTP (enroll, verify, replay, recovery)", () => {
  it("RS enroll + verify sukses, kode salah & replay ditolak, recovery sekali pakai", async () => {
    if (!dbAvailable) return;
    const rs = await createUser("rs1", "RS");
    const deviceId = randomUUID();

    const loginData = await login(rs, deviceId);
    expect(loginData.mfa_required).toBe(true);
    expect(loginData.token_purpose).toBe("MFA_ENROLLMENT");
    expect(loginData.access_token).toBeNull();

    // Challenge/enrollment token TIDAK bisa mengakses endpoint terlindungi.
    const misuse = await call("get", "/api/v1/auth/session", {
      token: loginData.enrollment_token,
      idempotencyKey: null,
    });
    expect(misuse.status).toBe(401);

    const enrollKey = idemKey();
    const enrollRes = await call("post", "/api/v1/auth/mfa/enroll", {
      token: loginData.enrollment_token,
      body: {},
      idempotencyKey: enrollKey,
    });
    expect(enrollRes.status).toBe(200);
    const secret = enrollRes.body.data.secret as string;
    issuedSecrets.push(secret);
    expect(enrollRes.body.data.otpauth_url).toContain(secret);

    // Hardening 1B: respons enroll berisi secret TIDAK disimpan/di-replay.
    // Key sama -> 409; enrollment asli tetap bisa dilanjutkan dengan token
    // enrollment dari login pertama (stateless) memakai key baru di bawah.
    const enrollReplay = await call("post", "/api/v1/auth/mfa/enroll", {
      token: loginData.enrollment_token,
      body: {},
      idempotencyKey: enrollKey,
    });
    expect(enrollReplay.status).toBe(409);
    expect(enrollReplay.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
    const storedEnroll = await testDb("idempotency_keys")
      .where({ key: enrollKey })
      .first();
    expect(JSON.stringify(storedEnroll.response_body)).not.toContain(secret);

    const validCode = currentTotpCode(secret);
    const wrongCode = `${(Number(validCode[0]) + 1) % 10}${validCode.slice(1)}`;
    const wrongRes = await call("post", "/api/v1/auth/mfa/verify", {
      token: loginData.enrollment_token,
      body: { otp_code: wrongCode },
    });
    expect(wrongRes.status).toBe(401);

    const verifyRes = await call("post", "/api/v1/auth/mfa/verify", {
      token: loginData.enrollment_token,
      body: { otp_code: validCode },
    });
    expect(verifyRes.status).toBe(200);
    const claims = decodeJwtPayload(verifyRes.body.data.access_token);
    expect(claims.purpose).toBe("ACCESS");
    expect(claims.mfaVerified).toBe(true);
    expect(claims.sub).toBe(rs.id);
    expect(claims.role).toBe("RS");
    expect(verifyRes.body.data.recovery_codes).toHaveLength(8);
    const recoveryCodes = verifyRes.body.data.recovery_codes as string[];
    issuedSecrets.push(...recoveryCodes);
    issuedSecrets.push(verifyRes.body.data.access_token, verifyRes.body.data.refresh_token);

    // Replay kode TOTP yang sama pada login berikutnya -> ditolak.
    const relogin = await login(rs, deviceId);
    expect(relogin.token_purpose).toBe("MFA_CHALLENGE");
    const replayRes = await call("post", "/api/v1/auth/mfa/verify", {
      token: relogin.challenge_token,
      body: { otp_code: validCode },
    });
    expect(replayRes.status).toBe(401);

    // Recovery code: sekali pakai berhasil, pemakaian kedua ditolak.
    const recoveryRes = await call("post", "/api/v1/auth/mfa/verify", {
      token: relogin.challenge_token,
      body: { otp_code: recoveryCodes[0] },
    });
    expect(recoveryRes.status).toBe(200);
    const relogin2 = await login(rs, deviceId);
    const recoveryReplay = await call("post", "/api/v1/auth/mfa/verify", {
      token: relogin2.challenge_token,
      body: { otp_code: recoveryCodes[0] },
    });
    expect(recoveryReplay.status).toBe(401);

    const audits = await testDb("audit_logs")
      .where({ actor_user_id: rs.id })
      .select("action");
    const actions = audits.map((a: { action: string }) => a.action);
    expect(actions).toContain("MFA_ENROLLMENT_STARTED");
    expect(actions).toContain("MFA_ENROLLED");
    expect(actions).toContain("MFA_VERIFIED");
    expect(actions).toContain("MFA_FAILED");
    expect(actions).toContain("LOGIN_SUCCESS");
  }, 60_000);

  it("flag MFA PUSKESMAS/DINKES false -> login penuh; true -> enrollment; RS selalu wajib", async () => {
    if (!dbAvailable) return;
    const service = await import("./auth.service.js");
    const baseConfig = service.getAuthConfig();

    const puskesmas = await createUser("pkm-flag", "PUSKESMAS", { mfaEnabled: false });
    const dinkes = await createUser("dk-flag", "DINKES", { mfaEnabled: false });

    // false (sesuai env uji): keduanya login langsung dapat token penuh.
    expect((await login(puskesmas, randomUUID())).token_purpose).toBe("ACCESS");
    expect((await login(dinkes, randomUUID())).token_purpose).toBe("ACCESS");

    // true (config override service): wajib enrollment, tanpa access token.
    const pkmTrue = await service.login(
      { username: puskesmas.username, password: puskesmas.password, device_id: randomUUID() },
      { ...baseConfig, mfaRequiredForPuskesmas: true },
    );
    expect(pkmTrue.mfa_required).toBe(true);
    expect(pkmTrue.token_purpose).toBe("MFA_ENROLLMENT");
    expect(pkmTrue.access_token).toBeNull();

    const dkTrue = await service.login(
      { username: dinkes.username, password: dinkes.password, device_id: randomUUID() },
      { ...baseConfig, mfaRequiredForDinkes: true },
    );
    expect(dkTrue.token_purpose).toBe("MFA_ENROLLMENT");

    // Matriks murni: RS selalu wajib; TRANSPORT tidak pernah wajib oleh flag.
    expect(service.isMfaRequiredForUser({ role: "RS", mfa_enabled: false }, baseConfig)).toBe(true);
    expect(service.isMfaRequiredForUser({ role: "TRANSPORT", mfa_enabled: false }, baseConfig)).toBe(false);
    expect(
      service.isMfaRequiredForUser(
        { role: "TRANSPORT", mfa_enabled: false },
        { ...baseConfig, mfaRequiredForPuskesmas: true, mfaRequiredForDinkes: true },
      ),
    ).toBe(false);
    expect(
      service.isMfaRequiredForUser(
        { role: "PUSKESMAS", mfa_enabled: true },
        baseConfig,
      ),
    ).toBe(true);
  }, 60_000);
});

describe("F8 — RBAC 4 aktor (US-RS-01, US-TRP-01, US-DNK-05)", () => {
  it("matriks izin + penolakan 403 tercatat di audit", async () => {
    if (!dbAvailable) return;
    const rs = await createUser("rs-rbac", "RS");
    const rsAuth = await enrollAndVerify(rs, randomUUID());
    const transport = await createUser("tr-rbac", "TRANSPORT", { mfaEnabled: false });
    const transportLogin = await login(transport, randomUUID());
    const dinkes = await createUser("dk-rbac", "DINKES", { mfaEnabled: false });
    const dinkesLogin = await login(dinkes, randomUUID());
    const puskesmas = await createUser("pkm-rbac", "PUSKESMAS", { mfaEnabled: false });
    const puskesmasLogin = await login(puskesmas, randomUUID());

    // Tanpa token: 401 di kedua endpoint penjaga.
    expect((await call("get", "/api/v1/audit-logs", { idempotencyKey: null })).status).toBe(401);
    expect((await call("get", "/api/v1/transport/assignments", { idempotencyKey: null })).status).toBe(401);

    // US-TRP-01: TRANSPORT boleh assignments, dan tidak ada data klinis.
    const assignments = await call("get", "/api/v1/transport/assignments", {
      token: transportLogin.access_token,
      idempotencyKey: null,
    });
    expect(assignments.status).toBe(200);
    expect(assignments.body.data.length).toBeGreaterThan(0);
    const first = assignments.body.data[0];
    expect(Object.keys(first).sort()).toEqual(
      ["from_facility_code", "id", "referral_id", "scheduled_at", "status", "to_facility_code", "weather_code"].sort(),
    );
    expect(JSON.stringify(assignments.body)).not.toContain("Keluhan klinis rahasia");

    // Lintas role: assignments ditolak untuk RS/PUSKESMAS/DINKES.
    for (const token of [rsAuth.access, puskesmasLogin.access_token, dinkesLogin.access_token]) {
      const res = await call("get", "/api/v1/transport/assignments", { token, idempotencyKey: null });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }

    // US-DNK-05: audit hanya DINKES.
    const auditOk = await call("get", "/api/v1/audit-logs", {
      token: dinkesLogin.access_token,
      idempotencyKey: null,
    });
    expect(auditOk.status).toBe(200);
    expect(Array.isArray(auditOk.body.data)).toBe(true);
    expect(auditOk.body.pagination.limit).toBe(20);
    for (const token of [rsAuth.access, transportLogin.access_token, puskesmasLogin.access_token]) {
      const res = await call("get", "/api/v1/audit-logs", { token, idempotencyKey: null });
      expect(res.status).toBe(403);
    }

    // Semua penolakan di atas tercatat RBAC_FORBIDDEN dengan aktor benar.
    const forbidden = await testDb("audit_logs")
      .where({ action: "RBAC_FORBIDDEN" })
      .select("actor_user_id");
    const actors = new Set(forbidden.map((r: { actor_user_id: string }) => r.actor_user_id));
    expect(actors.has(rs.id)).toBe(true);
    expect(actors.has(transport.id)).toBe(true);
    expect(actors.has(puskesmas.id)).toBe(true);
    expect(actors.has(dinkes.id)).toBe(true);

    // Session semua role yang terautentikasi penuh bisa diakses sendiri.
    const session = await call("get", "/api/v1/auth/session", {
      token: rsAuth.access,
      idempotencyKey: null,
    });
    expect(session.status).toBe(200);
    expect(session.body.data.user.role).toBe("RS");
    expect(session.body.data.wipe_required).toBe(false);
  }, 60_000);
});

describe("F8 — refresh rotasi/reuse & logout", () => {
  it("rotasi berhasil, reuse mencabut sesi keluarga & tercatat, logout mencabut", async () => {
    if (!dbAvailable) return;
    const user = await createUser("tr-refresh", "TRANSPORT", { mfaEnabled: false });
    const first = await login(user, randomUUID());

    const rotated = await call("post", "/api/v1/auth/refresh", {
      body: { refresh_token: first.refresh_token },
    });
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.refresh_token).not.toBe(first.refresh_token);
    const secondAccess = rotated.body.data.access_token as string;
    issuedSecrets.push(secondAccess, rotated.body.data.refresh_token, first.access_token, first.refresh_token);

    // Reuse refresh token lama -> 401 + semua token sid dicabut + audit.
    const reuse = await call("post", "/api/v1/auth/refresh", {
      body: { refresh_token: first.refresh_token },
    });
    expect(reuse.status).toBe(401);

    const sid = decodeJwtPayload(secondAccess).sid as string;
    const family = await testDb("refresh_tokens").where({ sid });
    expect(family.length).toBeGreaterThan(0);
    expect(family.every((r: { revoked_at: unknown }) => r.revoked_at !== null)).toBe(true);

    const reuseAudit = await testDb("audit_logs")
      .where({ actor_user_id: user.id, action: "REFRESH_TOKEN_REUSE" })
      .first();
    expect(reuseAudit).toBeTruthy();

    // Access token dari sesi yang dicabut karena reuse langsung ditolak.
    const afterReuse = await call("get", "/api/v1/transport/assignments", {
      token: secondAccess,
      idempotencyKey: null,
    });
    expect(afterReuse.status).toBe(401);

    // Logout: refresh dicabut & access lama ditolak.
    const user2 = await createUser("pkm-logout", "PUSKESMAS", { mfaEnabled: false });
    const login2 = await login(user2, randomUUID());
    const logoutRes = await call("post", "/api/v1/auth/logout", {
      token: login2.access_token,
      body: { refresh_token: login2.refresh_token },
    });
    expect(logoutRes.status).toBe(200);
    const refreshAfterLogout = await call("post", "/api/v1/auth/refresh", {
      body: { refresh_token: login2.refresh_token },
    });
    expect(refreshAfterLogout.status).toBe(401);
    const accessAfterLogout = await call("get", "/api/v1/auth/session", {
      token: login2.access_token,
      idempotencyKey: null,
    });
    // Session bersifat informatif untuk sinyal wipe; endpoint biasa menolak.
    expect(accessAfterLogout.status).toBe(200);
    const protectedAfterLogout = await call("get", "/api/v1/transport/assignments", {
      token: login2.access_token,
      idempotencyKey: null,
    });
    expect(protectedAfterLogout.status).toBe(401);
  }, 60_000);
});

describe("F8 — remote wipe (trigger, idempotency, sinyal, ack)", () => {
  it("alur lengkap perangkat hilang", async () => {
    if (!dbAvailable) return;
    const victim = await createUser("tr-wipe", "TRANSPORT", { mfaEnabled: false });
    const victimDevice = randomUUID();
    const victimLogin = await login(victim, victimDevice);
    const admin = await createUser("dk-wipe", "DINKES", { mfaEnabled: false });
    const adminLogin = await login(admin, randomUUID());
    issuedSecrets.push(victimLogin.access_token, victimLogin.refresh_token);

    // Tanpa Idempotency-Key -> 400.
    const noKey = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: adminLogin.access_token,
      body: {},
      idempotencyKey: null,
    });
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.code).toBe("VALIDATION_ERROR");

    // Non-admin (pemilik perangkat sendiri) tidak boleh memicu wipe admin.
    const byVictim = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: victimLogin.access_token,
      body: {},
    });
    expect(byVictim.status).toBe(403);

    const wipeKey = idemKey();
    const trigger = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: adminLogin.access_token,
      body: {},
      idempotencyKey: wipeKey,
    });
    expect(trigger.status).toBe(200);
    expect(trigger.body.data.status).toBe("WIPE_PENDING");
    expect(trigger.body.data.wipe_required).toBe(true);
    expect(trigger.body.data.refresh_tokens_revoked).toBeGreaterThan(0);

    // Replay key+payload sama -> respons tersimpan; payload beda -> 409.
    const replay = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: adminLogin.access_token,
      body: {},
      idempotencyKey: wipeKey,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(trigger.body.data);
    const conflict = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: adminLogin.access_token,
      body: { reason: "berbeda" },
      idempotencyKey: wipeKey,
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");

    // Refresh token korban langsung dicabut di DB.
    const refreshRows = await testDb("refresh_tokens").where({ device_id: victimDevice });
    expect(refreshRows.every((r: { revoked_at: unknown }) => r.revoked_at !== null)).toBe(true);

    // Access token lama ditolak endpoint terlindungi.
    const protectedRes = await call("get", "/api/v1/transport/assignments", {
      token: victimLogin.access_token,
      idempotencyKey: null,
    });
    expect(protectedRes.status).toBe(403);
    expect(protectedRes.body.error.code).toBe("DEVICE_REVOKED");

    // Cek status menampilkan sinyal wipeRequired.
    const session = await call("get", "/api/v1/auth/session", {
      token: victimLogin.access_token,
      idempotencyKey: null,
    });
    expect(session.status).toBe(200);
    expect(session.body.data.wipe_required).toBe(true);
    expect(session.body.data.device_status).toBe("WIPE_PENDING");

    // Ack oleh perangkat lain (token admin) -> 403; oleh korban -> 200.
    const ackWrong = await call("post", `/api/v1/devices/${victimDevice}/wipe-ack`, {
      token: adminLogin.access_token,
      body: {},
    });
    expect(ackWrong.status).toBe(403);
    const ack = await call("post", `/api/v1/devices/${victimDevice}/wipe-ack`, {
      token: victimLogin.access_token,
      body: {},
    });
    expect(ack.status).toBe(200);
    expect(ack.body.data.status).toBe("WIPED");

    const device = await testDb("devices").where({ device_id: victimDevice }).first();
    expect(device.status).toBe("WIPED");
    expect(device.wipe_requested_at).toBeTruthy();
    expect(device.wipe_acked_at).toBeTruthy();

    const wipeAudits = await testDb("audit_logs")
      .whereIn("action", ["WIPE_REQUESTED", "WIPE_ACKED"])
      .select("action", "actor_user_id");
    expect(wipeAudits.some((a: { action: string }) => a.action === "WIPE_REQUESTED")).toBe(true);
    expect(wipeAudits.some((a: { action: string }) => a.action === "WIPE_ACKED")).toBe(true);

    // Refresh korban setelah wipe -> 403 DEVICE_REVOKED.
    const refreshAfterWipe = await call("post", "/api/v1/auth/refresh", {
      body: { refresh_token: victimLogin.refresh_token },
    });
    expect(refreshAfterWipe.status).toBe(403);
  }, 60_000);
});

describe("F8 — audit append-only, filter, dan bebas rahasia", () => {
  it("UPDATE/DELETE audit_logs ditolak trigger; metadata bebas secret", async () => {
    if (!dbAvailable) return;
    await expect(
      testDb("audit_logs").whereNotNull("id").update({ action: "LOGIN_SUCCESS" }),
    ).rejects.toThrow(/append-only/);
    await expect(testDb("audit_logs").whereNotNull("id").delete()).rejects.toThrow(
      /append-only/,
    );

    const rows = await testDb("audit_logs").select("metadata");
    const allMetadata = JSON.stringify(rows);
    for (const secret of issuedSecrets) {
      expect(allMetadata).not.toContain(secret);
    }

    // Filter endpoint: aksi WIPE_REQUESTED oleh admin wipe pada test sebelumnya.
    const admin = users["dk-wipe"];
    if (!admin) throw new Error("Admin wipe dari test sebelumnya tidak ditemukan.");
    const adminLogin = await login(admin, randomUUID());
    const filtered = await call(
      "get",
      `/api/v1/audit-logs?action=WIPE_REQUESTED&actor_user_id=${admin.id}&limit=5`,
      { token: adminLogin.access_token, idempotencyKey: null },
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.length).toBeGreaterThan(0);
    expect(
      filtered.body.data.every(
        (r: { action: string; actor_user_id: string }) =>
          r.action === "WIPE_REQUESTED" && r.actor_user_id === admin.id,
      ),
    ).toBe(true);
  }, 60_000);
});

describe("Hardening 1B — session kedaluwarsa, admin devices, redaksi idempotency", () => {
  it("token kedaluwarsa ≤7 hari tetap bisa membaca sinyal wipe di /auth/session", async () => {
    if (!dbAvailable) return;
    const victim = await createUser("tr-exp", "TRANSPORT", { mfaEnabled: false });
    const victimDevice = randomUUID();
    const victimLogin = await login(victim, victimDevice);
    const admin = await createUser("dk-exp", "DINKES", { mfaEnabled: false });
    const adminLogin = await login(admin, randomUUID());

    const wipe = await call("post", `/api/v1/admin/devices/${victimDevice}/wipe`, {
      token: adminLogin.access_token,
      body: {},
    });
    expect(wipe.status).toBe(200);

    // Token ACCESS yang sudah kedaluwarsa 2 jam (signature valid, dv terkini).
    const tokenModule = await import("./token.js");
    const deviceRow = await testDb("devices").where({ device_id: victimDevice }).first();
    const expiredToken = tokenModule.signToken({
      sub: victim.id,
      role: "TRANSPORT",
      purpose: "ACCESS",
      ttlMinutes: -120,
      mfaVerified: true,
      sid: randomUUID(),
      did: victimDevice,
      dv: deviceRow.session_version,
      tv: 0,
    }).token;

    const session = await call("get", "/api/v1/auth/session", {
      token: expiredToken,
      idempotencyKey: null,
    });
    expect(session.status).toBe(200);
    expect(session.body.data.wipe_required).toBe(true);
    expect(session.body.data.device_status).toBe("WIPE_PENDING");

    // Endpoint data biasa tetap menolak token kedaluwarsa itu.
    const protectedRes = await call("get", "/api/v1/transport/assignments", {
      token: expiredToken,
      idempotencyKey: null,
    });
    expect(protectedRes.status).toBe(401);

    // Token refresh korban juga memberi sinyal yang sama (403 + details).
    const refresh = await call("post", "/api/v1/auth/refresh", {
      body: { refresh_token: victimLogin.refresh_token },
    });
    expect(refresh.status).toBe(403);
    expect(refresh.body.error.code).toBe("DEVICE_REVOKED");
    expect(refresh.body.error.details.wipe_required).toBe(true);
  }, 60_000);

  it("GET /admin/devices hanya DINKES dan memuat perangkat terdaftar", async () => {
    if (!dbAvailable) return;
    const transport = await createUser("tr-devlist", "TRANSPORT", { mfaEnabled: false });
    const deviceId = randomUUID();
    await login(transport, deviceId);
    const dinkes = await createUser("dk-devlist", "DINKES", { mfaEnabled: false });
    const dinkesLogin = await login(dinkes, randomUUID());
    const rs = await createUser("rs-devlist", "RS");
    const rsAuth = await enrollAndVerify(rs, randomUUID());

    const list = await call("get", "/api/v1/admin/devices?limit=50", {
      token: dinkesLogin.access_token,
      idempotencyKey: null,
    });
    expect(list.status).toBe(200);
    const found = list.body.data.find(
      (d: { device_id: string }) => d.device_id === deviceId,
    );
    expect(found).toBeTruthy();
    expect(found.username).toBe(transport.username);
    expect(found.status).toBe("ACTIVE");

    const forbidden = await call("get", "/api/v1/admin/devices", {
      token: rsAuth.access,
      idempotencyKey: null,
    });
    expect(forbidden.status).toBe(403);
    const audit = await testDb("audit_logs")
      .where({ actor_user_id: rs.id, action: "RBAC_FORBIDDEN" })
      .first();
    expect(audit).toBeTruthy();
  }, 60_000);

  it("respons login tidak menyimpan token/password mentah di idempotency_keys", async () => {
    if (!dbAvailable) return;
    const user = await createUser("dk-idem", "DINKES", { mfaEnabled: false });
    const key = idemKey();
    const deviceId = randomUUID();
    const loginBody = { username: user.username, password: user.password, device_id: deviceId };
    const res = await call("post", "/api/v1/auth/login", {
      body: loginBody,
      idempotencyKey: key,
    });
    expect(res.status).toBe(200);
    const accessToken = res.body.data.access_token as string;
    const refreshToken = res.body.data.refresh_token as string;
    issuedSecrets.push(accessToken, refreshToken);

    const row = await testDb("idempotency_keys").where({ key }).first();
    const storedText = JSON.stringify(row.response_body);
    expect(storedText).not.toContain(accessToken);
    expect(storedText).not.toContain(refreshToken);
    expect(storedText).not.toContain(user.password);

    // Replay key yang sama pada respons kredensial -> 409, bukan token lama.
    const replay = await call("post", "/api/v1/auth/login", {
      body: loginBody,
      idempotencyKey: key,
    });
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
  }, 60_000);
});

describe("F8 — gerbang BR-08 tetap aktif", () => {
  it("assertDpiaApproved melempar PRE_DPIA_BLOCKED saat DPIA_APPROVED=false", async () => {
    if (!dbAvailable) return;
    const service = await import(
      "../../modules/migrationBatches/migrationBatches.service.js"
    );
    expect(() => service.assertDpiaApproved()).toThrowError(
      expect.objectContaining({ code: "PRE_DPIA_BLOCKED", status: 403 }),
    );
  });
});
