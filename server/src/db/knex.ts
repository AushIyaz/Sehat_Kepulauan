import knex, { type Knex } from "knex";
import { env } from "../config/env.js";

/** Instance Knex tunggal. Pembuatan instance tidak membuka koneksi. */
export const db: Knex = knex({
  client: "pg",
  connection: env.DATABASE_URL
    ? env.DATABASE_URL
    : {
        host: env.PGHOST,
        port: env.PGPORT,
        user: env.PGUSER,
        password: env.PGPASSWORD,
        database: env.PGDATABASE,
      },
  pool: { min: 0, max: 10 },
});
