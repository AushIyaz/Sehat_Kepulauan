import "./config/loadEnvFile.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { db } from "./db/knex.js";

const app = createApp();

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`Server SehatKepulauan berjalan di http://${env.HOST}:${env.PORT}`);
});

async function shutdown(): Promise<void> {
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
