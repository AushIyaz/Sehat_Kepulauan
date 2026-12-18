import "./src/config/loadEnvFile.js";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";

/**
 * Konfigurasi Knex konvensional. Perintah npm proyek memakai
 * `src/db/cli.ts` (tsx) agar migrasi TS berjalan tanpa build terpisah;
 * file ini disediakan untuk tooling knex CLI standar.
 */
const here = fileURLToPath(new URL(".", import.meta.url));

const config: Knex.Config = {
  client: "pg",
  connection:
    process.env.DATABASE_URL ??
    {
      host: process.env.PGHOST ?? "localhost",
      port: Number(process.env.PGPORT ?? 5432),
      user: process.env.PGUSER ?? "sehat_user",
      password: process.env.PGPASSWORD ?? "CHANGE_ME",
      database: process.env.PGDATABASE ?? "sehatkepulauan_dev",
    },
  migrations: {
    directory: `${here}src/db/migrations`,
    extension: "ts",
  },
  seeds: {
    directory: `${here}src/db/seeds`,
  },
};

export default config;
