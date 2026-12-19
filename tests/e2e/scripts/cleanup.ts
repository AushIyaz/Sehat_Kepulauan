import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import knex from "knex";

/** Drop schema E2E + hapus state rahasia lokal. Aman diulang. */
process.env.NODE_ENV = "test";
const { env } = await import("../../../server/src/config/env.js");

const statePath = fileURLToPath(new URL("../.e2e-state.json", import.meta.url));
const baseConnection =
  env.DATABASE_URL ??
  ({
    host: env.PGHOST,
    port: env.PGPORT,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    database: env.PGDATABASE,
  } as const);

if (!existsSync(statePath)) {
  // Bersihkan schema E2E yatim dari run yang gagal sebelum state ditulis.
  const admin = knex({ client: "pg", connection: baseConnection });
  const result = await admin.raw(
    "select nspname from pg_namespace where nspname like 'test_e2e_%'",
  );
  for (const row of result.rows as { nspname: string }[]) {
    if (/^test_e2e_[a-z0-9]+$/.test(row.nspname)) {
      await admin.raw(`DROP SCHEMA IF EXISTS "${row.nspname}" CASCADE`);
      console.log(`E2E yatim dibersihkan: ${row.nspname}`);
    }
  }
  await admin.destroy();
} else {
  const state = JSON.parse(readFileSync(statePath, "utf8")) as { schema: string };
  if (!/^test_e2e_[a-z0-9]+$/.test(state.schema)) {
    throw new Error("Nama schema E2E tidak valid; menolak DROP.");
  }
  const admin = knex({
    client: "pg",
    connection:
      env.DATABASE_URL ??
      ({
        host: env.PGHOST,
        port: env.PGPORT,
        user: env.PGUSER,
        password: env.PGPASSWORD,
        database: env.PGDATABASE,
      } as const),
  });
  await admin.raw(`DROP SCHEMA IF EXISTS "${state.schema}" CASCADE`);
  await admin.destroy();
  unlinkSync(statePath);
  console.log(`E2E dibersihkan: schema ${state.schema} di-drop.`);
}
