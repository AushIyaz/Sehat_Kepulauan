import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import knex from "knex";

/**
 * Menyiapkan lingkungan E2E TERISOLASI:
 * - schema unik di database aktif (bukan public/seed dev),
 * - migrasi + seed sintetis + akun uji khusus E2E (bukan demo.*),
 * - state rahasia acak ditulis ke tests/e2e/.e2e-state.json (gitignored,
 *   dihapus oleh cleanup).
 * Hanya boleh NODE_ENV=test.
 */
process.env.NODE_ENV = "test";
const { env } = await import("../../../server/src/config/env.js");

if (process.env.NODE_ENV === "production") {
  throw new Error("E2E prepare dilarang di production.");
}

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const statePath = fileURLToPath(new URL("../.e2e-state.json", import.meta.url));
const schema = `test_e2e_${randomBytes(4).toString("hex")}`;

const baseUrl =
  env.DATABASE_URL ??
  `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(
    env.PGPASSWORD,
  )}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}`;
const baseConnection =
  env.DATABASE_URL ??
  ({
    host: env.PGHOST,
    port: env.PGPORT,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    database: env.PGDATABASE,
  } as const);

const admin = knex({ client: "pg", connection: baseConnection });
await admin.raw(`CREATE SCHEMA "${schema}"`);

const url = new URL(baseUrl);
url.searchParams.set("options", `-c search_path=${schema},public`);
const databaseUrl = url.toString();

const secrets = {
  JWT_SECRET: randomBytes(48).toString("base64url"),
  MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  PII_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  NIK_HASH_PEPPER: randomBytes(24).toString("hex"),
};
const password = `E2e-${randomBytes(18).toString("base64url")}`;

function npm(args: string[]): void {
  const result = spawnSync("npm", args, {
    cwd: repoRoot,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      NODE_ENV: "test",
      E2E_PASSWORD: password,
    },
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) {
    throw new Error(`Perintah gagal (exit ${result.status}): npm ${args.join(" ")}`);
  }
}

try {
  npm(["run", "migrate", "--workspace=@sehatkepulauan/server"]);
  npm(["run", "seed", "--workspace=@sehatkepulauan/server"]);
} catch (error) {
  // Jangan tinggalkan schema yatim bila persiapan gagal.
  await admin.raw(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.destroy();
  throw error;
}

const accounts = {
  pkm: { username: "e2e.pkm", role: "PUSKESMAS", facility: "PKM-MLK-01" },
  rs: { username: "e2e.rs", role: "RS", facility: "RSU-MLK-01" },
  rs2: { username: "e2e.rs2", role: "RS", facility: "RSU-MLK-01" },
  dinkes: { username: "e2e.dinkes", role: "DINKES", facility: "DINKES-MLK-01" },
  transport: {
    username: "e2e.transport",
    role: "TRANSPORT",
    facility: "none",
  },
} as const;

try {
  for (const account of Object.values(accounts)) {
    npm([
      "run",
      "dev:provision-user",
      "--workspace=@sehatkepulauan/server",
      "--",
      "--username",
      account.username,
      "--role",
      account.role,
      "--facility-code",
      account.facility,
      "--password-env",
      "E2E_PASSWORD",
    ]);
  }
} catch (error) {
  await admin.raw(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.destroy();
  throw error;
}

writeFileSync(
  statePath,
  JSON.stringify(
    {
      schema,
      databaseUrl,
      secrets,
      accounts,
      password,
    },
    null,
    2,
  ),
  "utf8",
);

await admin.destroy();
console.log(`E2E siap: schema ${schema} (akun uji khusus, bukan demo.*)`);
