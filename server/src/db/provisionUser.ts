import "../config/loadEnvFile.js";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { ROLES, type Role } from "@sehatkepulauan/shared";
import { env } from "../config/env.js";
import { db } from "./knex.js";
import { hashPassword } from "../modules/auth/crypto.js";

/**
 * Provisioning akun uji DEV (Prompt 1B) — membuat/reset satu akun aktor
 * dengan hash scrypt agar bisa login end-to-end dari browser.
 *
 * Keamanan:
 * - Ditolak keras bila NODE_ENV=production.
 * - TIDAK ADA password default/hardcoded. Password dibaca dari variabel
 *   env yang ditunjuk `--password-env=<NAMA>` (direkomendasikan) atau
 *   prompt interaktif TTY. Opsi `--password=<nilai>` DITOLAK karena
 *   bocor ke shell history/process list.
 * - Output hanya username/role/id/status — tidak pernah password/hash.
 */

export interface ProvisionOptions {
  username?: string | undefined;
  role?: Role | undefined;
  name?: string | undefined;
  facilityCode?: string | undefined;
  passwordEnv?: string | undefined;
  resetPassword: boolean;
  disableMfa: boolean;
  mfaEnabled: boolean;
  help: boolean;
}

export const PROVISION_USAGE = `Penggunaan provisioning akun uji (dev saja):
  npm run dev:provision-user -- --username <baru> --role <PUSKESMAS|RS|TRANSPORT|DINKES> --password-env <NAMA_ENV>
  npm run dev:provision-user -- --username <lama> --reset-password --password-env <NAMA_ENV>
Opsi: --name <nama> --facility-code <KODE|none> --mfa-enabled --disable-mfa --reset-password --help
Password diambil dari env yang ditunjuk --password-env (min. 12 karakter).
Tanpa flag itu, skrip meminta input interaktif (hanya di TTY).`;

export function assertNotProduction(nodeEnv: string): void {
  if (nodeEnv === "production") {
    throw new Error(
      "Provisioning akun uji dilarang dijalankan di production (NODE_ENV=production).",
    );
  }
}

export function parseProvisionArgs(argv: string[]): ProvisionOptions {
  const options: ProvisionOptions = {
    resetPassword: false,
    disableMfa: false,
    mfaEnabled: false,
    help: false,
  };
  // Dukung dua gaya: `--username=nilai` dan `--username nilai`.
  const valueFlags = new Set([
    "username",
    "role",
    "name",
    "facility-code",
    "password-env",
  ]);
  const normalized: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    const name = arg.startsWith("--") ? arg.slice(2) : "";
    if (name && !arg.includes("=") && valueFlags.has(name)) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        normalized.push(`${arg}=${next}`);
        i += 1;
        continue;
      }
    }
    normalized.push(arg);
  }
  for (const arg of normalized) {
    if (arg.startsWith("--password=") || arg === "--password") {
      throw new Error(
        "Opsi --password=<nilai> dilarang (bocor ke history). Gunakan --password-env=<NAMA_ENV>.",
      );
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--reset-password") {
      options.resetPassword = true;
    } else if (arg === "--disable-mfa") {
      options.disableMfa = true;
    } else if (arg === "--mfa-enabled") {
      options.mfaEnabled = true;
    } else if (arg.startsWith("--username=")) {
      options.username = arg.slice("--username=".length);
    } else if (arg.startsWith("--role=")) {
      const role = arg.slice("--role=".length).toUpperCase();
      if (!(ROLES as readonly string[]).includes(role)) {
        throw new Error(`Role tidak valid: ${role}. Pilihan: ${ROLES.join(", ")}.`);
      }
      options.role = role as Role;
    } else if (arg.startsWith("--name=")) {
      options.name = arg.slice("--name=".length);
    } else if (arg.startsWith("--facility-code=")) {
      options.facilityCode = arg.slice("--facility-code=".length);
    } else if (arg.startsWith("--password-env=")) {
      options.passwordEnv = arg.slice("--password-env=".length);
    } else {
      throw new Error(`Opsi tidak dikenal: ${arg}`);
    }
  }
  return options;
}

export function validateUsername(username: string): string {
  const normalized = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,64}$/.test(normalized)) {
    throw new Error(
      "Username harus 3-64 karakter huruf kecil/angka/titik/underscore/dash.",
    );
  }
  return normalized;
}

export function resolvePasswordFromEnv(
  passwordEnv: string,
  source: NodeJS.ProcessEnv = process.env,
): string {
  const value = source[passwordEnv];
  if (!value) {
    throw new Error(
      `Variabel env ${passwordEnv} kosong; isi password akun uji di situ (jangan commit).`,
    );
  }
  return value;
}

export function validatePassword(password: string): void {
  if (password.length < 12) {
    throw new Error("Password akun uji minimal 12 karakter.");
  }
}

interface ProvisionResult {
  action: "created" | "updated";
  id: string;
  username: string;
  role: Role;
  mfaStatus: string;
}

async function provisionUser(
  options: ProvisionOptions & { username: string; role: Role },
  password: string,
): Promise<ProvisionResult> {
  validatePassword(password);
  const passwordHash = await hashPassword(password);

  let facilityId: string | null | undefined;
  if (options.facilityCode !== undefined) {
    if (options.facilityCode.toLowerCase() === "none") {
      facilityId = null;
    } else {
      const facility = await db("facilities")
        .where({ code: options.facilityCode })
        .select("id")
        .first();
      if (!facility) {
        throw new Error(`Fasilitas tidak ditemukan: ${options.facilityCode}`);
      }
      facilityId = facility.id as string;
    }
  }

  const existing = await db("users")
    .where({ username: options.username })
    .select("id", "role", "mfa_status", "token_version")
    .first();

  const forceMfa = options.role === "RS" || options.mfaEnabled;
  if (options.disableMfa && options.role === "RS") {
    throw new Error("MFA untuk role RS tidak boleh dinonaktifkan.");
  }

  if (!existing) {
    const mfaStatus = forceMfa && !options.disableMfa ? "PENDING_ENROLLMENT" : "DISABLED";
    const [row] = await db("users")
      .insert({
        username: options.username,
        password_hash: passwordHash,
        role: options.role,
        name: options.name ?? options.username,
        facility_id: facilityId ?? null,
        mfa_enabled: forceMfa && !options.disableMfa,
        mfa_status: mfaStatus,
        totp_secret_encrypted: null,
      })
      .returning(["id", "username", "role"]);
    return { action: "created", id: row.id, username: row.username, role: row.role, mfaStatus };
  }

  if (!options.resetPassword) {
    throw new Error(
      `Username ${options.username} sudah ada; gunakan --reset-password untuk meresetnya.`,
    );
  }

  const patch: Record<string, unknown> = {
    password_hash: passwordHash,
    // Reset kredensial menggugurkan access token lama.
    token_version: Number(existing.token_version ?? 0) + 1,
  };
  if (options.name) patch.name = options.name;
  if (facilityId !== undefined) patch.facility_id = facilityId;

  let mfaStatus = existing.mfa_status as string;
  if (options.disableMfa) {
    patch.mfa_enabled = false;
    patch.mfa_status = "DISABLED";
    patch.totp_secret_encrypted = null;
    patch.mfa_last_verified_step = null;
    await db("mfa_recovery_codes").where({ user_id: existing.id }).delete();
    mfaStatus = "DISABLED";
  } else if (forceMfa && existing.mfa_status !== "ENABLED") {
    // Wajibkan (re-)enrollment: secret & recovery code lama dibersihkan.
    patch.mfa_enabled = true;
    patch.mfa_status = "PENDING_ENROLLMENT";
    patch.totp_secret_encrypted = null;
    patch.mfa_last_verified_step = null;
    await db("mfa_recovery_codes").where({ user_id: existing.id }).delete();
    mfaStatus = "PENDING_ENROLLMENT";
  }
  await db("users").where({ id: existing.id }).update(patch);
  return {
    action: "updated",
    id: existing.id,
    username: options.username,
    role: options.role,
    mfaStatus,
  };
}

async function main(): Promise<void> {
  assertNotProduction(env.NODE_ENV);
  const options = parseProvisionArgs(process.argv.slice(2));
  if (options.help) {
    console.log(PROVISION_USAGE);
    return;
  }

  const needsInteractive =
    !options.username || !options.role || !options.passwordEnv;
  if (needsInteractive && !stdin.isTTY) {
    throw new Error(
      `Mode non-interaktif: lengkapi --username, --role, dan --password-env.\n${PROVISION_USAGE}`,
    );
  }

  const rl = needsInteractive
    ? createInterface({ input: stdin, output: stdout })
    : null;
  try {
    let username = options.username;
    if (!username && rl) {
      username = (await rl.question("Username: ")).trim();
    }
    let role = options.role;
    if (!role && rl) {
      const answer = (await rl.question(`Role (${ROLES.join("/")}): `))
        .trim()
        .toUpperCase();
      if (!(ROLES as readonly string[]).includes(answer)) {
        throw new Error(`Role tidak valid: ${answer}.`);
      }
      role = answer as Role;
    }
    if (!username || !role) {
      throw new Error(`Username dan role wajib diisi.\n${PROVISION_USAGE}`);
    }
    const normalizedUsername = validateUsername(username);

    let password: string;
    if (options.passwordEnv) {
      password = resolvePasswordFromEnv(options.passwordEnv);
    } else if (rl) {
      console.log(
        "Peringatan: password yang diketik terlihat di terminal. Lebih aman memakai --password-env.",
      );
      password = await rl.question("Password akun uji (baru): ");
      const confirmation = await rl.question("Ulangi password: ");
      if (password !== confirmation) throw new Error("Password tidak sama.");
    } else {
      throw new Error("Password tidak tersedia.");
    }

    const result = await provisionUser(
      { ...options, username: normalizedUsername, role },
      password,
    );
    console.log(
      `${result.action === "created" ? "Akun uji dibuat" : "Akun uji diperbarui"}: username=${result.username} role=${result.role} id=${result.id} mfa_status=${result.mfaStatus}`,
    );
  } finally {
    rl?.close();
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("provisionUser.ts") || process.argv[1]?.endsWith("provisionUser.js")) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
