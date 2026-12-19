import { randomBytes, randomUUID } from "node:crypto";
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

// Data E2E deterministik untuk F12 (CONFIRMED) dan UI konflik DINKES.
const schemaDb = knex({ client: "pg", connection: databaseUrl });
const facilities = await schemaDb("facilities")
  .whereIn("code", ["PKM-MLK-01", "RSU-MLK-01"])
  .select("id", "code");
const pkmId = facilities.find((f: { code: string }) => f.code === "PKM-MLK-01")?.id;
const rsId = facilities.find((f: { code: string }) => f.code === "RSU-MLK-01")?.id;
const village = await schemaDb("villages").first("id");
const patientId = randomUUID();
const referralId = randomUUID();
const conflictId = randomUUID();
const referralCode = "REF-E2E-F12-0001";
await schemaDb("patients").insert({
  id: patientId,
  synthetic_code: `SYN-E2E-F12-${randomBytes(3).toString("hex").toUpperCase()}`,
  display_name: "Pasien E2E F12",
  age_years: 40,
  sex: "L",
  village_id: village?.id ?? null,
  origin_facility_id: pkmId,
});
await schemaDb("referrals").insert({
  id: referralId,
  referral_code: referralCode,
  patient_id: patientId,
  from_facility_id: pkmId,
  to_facility_id: rsId,
  status: "CONFIRMED",
  urgency: "RUTIN",
  weather_code: "NORMAL",
  age_years: 40,
  sex: "L",
  chief_complaint: "Keluhan E2E F12 (sintetis)",
  working_diagnosis: "Diagnosis E2E F12 (sintetis)",
  icd10_code: "A09.9",
  vital_signs: "TD 120/80 (sintetis)",
  treatments_given: "Rehidrasi (sintetis)",
  referral_reason: "Observasi E2E (sintetis)",
  decision_at_device: new Date(Date.now() - 3_600_000),
  received_at_server: new Date(Date.now() - 3_600_000),
  confirmed_at: new Date(Date.now() - 3_000_000),
  clinical_completeness_pct: 100,
  missing_fields_pending_json: JSON.stringify([]),
});
await schemaDb("sync_conflicts").insert({
  id: conflictId,
  entity_id: referralId,
  entity_type: "REFERRAL",
  conflict_type: "FIELD_MISMATCH",
  client_payload: JSON.stringify({ weather_code: "HIGH_WAVE_BMKG" }),
  server_payload: JSON.stringify({ weather_code: "NORMAL" }),
  resolution_status: "TERBUKA",
  decision_at_device: new Date(),
  received_at_server: new Date(),
  client_mutation_key: randomUUID(),
});
await schemaDb.destroy();

writeFileSync(
  statePath,
  JSON.stringify(
    {
      schema,
      databaseUrl,
      secrets,
      accounts,
      password,
      fixtures: { referralId, referralCode, conflictId, patientId },
    },
    null,
    2,
  ),
  "utf8",
);

await admin.destroy();
console.log(`E2E siap: schema ${schema} (akun uji khusus, bukan demo.*)`);
