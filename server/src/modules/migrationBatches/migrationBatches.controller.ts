import type { NextFunction, Request, Response } from "express";
import { listMigrationBatches } from "./migrationBatches.service.js";

export async function getMigrationBatches(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({
      data: await listMigrationBatches(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postMigrationBatchCommit(_req: Request, res: Response, _next: NextFunction): Promise<void> {
  res.status(501).json({
    error: {
      code: "NOT_IMPLEMENTED",
      message: "Commit migrasi F10 adalah stub Iterasi 3 dan terblokir selama dpia_approved = false (BR-08).",
    },
  });
}
