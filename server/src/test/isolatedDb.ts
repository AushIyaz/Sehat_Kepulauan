import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import knex, { type Knex } from "knex";
import { env } from "../config/env.js";

/**
 * Database uji terisolasi TANPA `CREATE DATABASE`:
 * buat schema unik di database aktif, arahkan `search_path` koneksi uji
 * ke schema itu (+ public untuk extension), jalankan migrasi dari nol,
 * lalu `DROP SCHEMA ... CASCADE` saat selesai. Seed/dev di `public`
 * tidak pernah disentuh.
 *
 * Pengaman: HANYA boleh saat NODE_ENV=test; production ditolak keras.
 */

export interface IsolatedTestDb {
  db: Knex;
  schema: string;
  databaseUrl: string;
  cleanup(): Promise<void>;
}

function assertTestOnly(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Isolated test schema DILARANG di production (NODE_ENV=production).",
    );
  }
  if (process.env.NODE_ENV !== "test") {
    throw new Error(
      "Isolated test schema hanya boleh dijalankan dengan NODE_ENV=test.",
    );
  }
}

function baseConnection(): NonNullable<Knex.Config["connection"]> {
  return env.DATABASE_URL
    ? env.DATABASE_URL
    : {
        host: env.PGHOST,
        port: env.PGPORT,
        user: env.PGUSER,
        password: env.PGPASSWORD,
        database: env.PGDATABASE,
      };
}

function baseUrl(): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  return `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(
    env.PGPASSWORD,
  )}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}`;
}

export async function createIsolatedTestDb(
  prefix = "test_slice2",
): Promise<IsolatedTestDb> {
  assertTestOnly();
  if (!/^[a-z0-9_]+$/.test(prefix)) {
    throw new Error("Prefix schema hanya huruf kecil/angka/underscore.");
  }
  const schema = `${prefix}_${randomBytes(4).toString("hex")}`;
  const admin = knex({ client: "pg", connection: baseConnection() });
  await admin.raw(`CREATE SCHEMA "${schema}"`);

  const url = new URL(baseUrl());
  url.searchParams.set("options", `-c search_path=${schema},public`);
  const databaseUrl = url.toString();
  const db = knex({ client: "pg", connection: databaseUrl });

  let cleaned = false;
  return {
    db,
    schema,
    databaseUrl,
    async cleanup(): Promise<void> {
      if (cleaned) return;
      cleaned = true;
      await db.destroy().catch(() => undefined);
      await admin
        .raw(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
        .catch(() => undefined);
      await admin.destroy().catch(() => undefined);
    },
  };
}

export async function migrateTestDb(db: Knex): Promise<void> {
  const directory = fileURLToPath(
    new URL("../db/migrations/", import.meta.url),
  );
  await db.migrate.latest({ directory });
}
