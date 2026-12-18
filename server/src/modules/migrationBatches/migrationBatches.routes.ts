import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getMigrationBatches, postMigrationBatchCommit } from "./migrationBatches.controller.js";

export const migrationBatchesRouter = Router();
migrationBatchesRouter.get("/", getMigrationBatches);
migrationBatchesRouter.post("/:id/commit", requireIdempotencyKey, postMigrationBatchCommit);
