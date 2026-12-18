import "../config/loadEnvFile.js";
import { fileURLToPath } from "node:url";
import { db } from "./knex.js";

/**
 * Runner migrasi/seed berbasis tsx (dev) — setara build dist saat produksi.
 * Penggunaan: `npm run migrate|seed|migrate:rollback --workspace=@sehatkepulauan/server`
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const directory = `${here}migrations`;
const seedDirectory = `${here}seeds`;

async function main(): Promise<void> {
  const command = process.argv[2] ?? "migrate";
  try {
    if (command === "migrate") {
      const [, applied] = await db.migrate.latest({ directory });
      console.log(`Migrasi selesai: ${applied.length} file diterapkan.`);
    } else if (command === "rollback") {
      const [, rolledBack] = await db.migrate.rollback({ directory });
      console.log(`Rollback selesai: ${rolledBack.length} file dibatalkan.`);
    } else if (command === "seed") {
      await db.seed.run({ directory: seedDirectory });
      console.log("Seed sintetis selesai.");
    } else {
      throw new Error(`Perintah tidak dikenal: ${command}`);
    }
  } finally {
    await db.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
