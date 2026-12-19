import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getMigrationBatches,
  postMigrationBatchCommit,
  postMigrationCommit,
  postMigrationDryRun,
} from "./migrationBatches.controller.js";

/**
 * F10 impor data historis. Semua DINKES-only; commit selalu diblokir
 * BR-08 selama DPIA_APPROVED=false dan dicatat ke audit.
 */
export const migrationBatchesRouter = Router();
migrationBatchesRouter.use(requireAuth, requireRole("DINKES"));
migrationBatchesRouter.get("/", getMigrationBatches);
migrationBatchesRouter.post(
  "/:id/commit",
  idempotency,
  postMigrationBatchCommit,
);

/** Path kanonik sesuai kontrak. */
export const migrationsRouter = Router();
migrationsRouter.use(requireAuth, requireRole("DINKES"));
migrationsRouter.post("/dry-run", idempotency, postMigrationDryRun);
migrationsRouter.post("/commit", idempotency, postMigrationCommit);
