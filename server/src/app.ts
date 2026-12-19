import cors from "cors";
import express, { type Express } from "express";
import { MAX_PAYLOAD_BYTES } from "@sehatkepulauan/shared";
import { compressionMiddleware } from "./middleware/compression.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { referralsRouter } from "./modules/referrals/referrals.routes.js";
import { transportRouter } from "./modules/transport/transport.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { masterRouter } from "./modules/master/master.routes.js";
import { patientsRouter } from "./modules/patients/patients.routes.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { followUpsRouter } from "./modules/followUps/followUps.routes.js";
import { consultationsRouter } from "./modules/consultations/consultations.routes.js";
import { syncRouter } from "./modules/sync/sync.routes.js";
import {
  migrationBatchesRouter,
  migrationsRouter,
} from "./modules/migrationBatches/migrationBatches.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { exportsRouter } from "./modules/exports/exports.routes.js";

/**
 * Aplikasi Express (tanpa listen) agar mudah diuji supertest.
 * - Kompresi Brotli/Gzip (compression memilih berdasarkan Accept-Encoding).
 * - Batas body JSON 50 KB sesuai kontrak API (AGENTS.md §3).
 */
export function createApp(): Express {
  const app = express();
  app.use(cors());
  app.use(compressionMiddleware);
  app.use(express.json({ limit: MAX_PAYLOAD_BYTES }));

  app.use("/api/v1/health", healthRouter);
  app.use("/api/v1", authRouter);
  app.use("/api/v1/master", masterRouter);
  app.use("/api/v1/patients", patientsRouter);
  app.use("/api/v1/audit-logs", auditRouter);
  app.use("/api/v1/transport", transportRouter);
  app.use("/api/v1/referrals", referralsRouter);
  app.use("/api/v1/follow-ups", followUpsRouter);
  app.use("/api/v1/consultations", consultationsRouter);
  app.use("/api/v1/sync", syncRouter);
  app.use("/api/v1/dashboard", dashboardRouter);
  app.use("/api/v1", exportsRouter);
  app.use("/api/v1/migration-batches", migrationBatchesRouter);
  app.use("/api/v1/migrations", migrationsRouter);

  app.use(errorHandler);
  return app;
}
