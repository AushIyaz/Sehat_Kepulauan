import type { NextFunction, Request, Response } from "express";
import {
  migrationCommitRequestSchema,
  migrationDryRunRequestSchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  commitMigration,
  listMigrationBatches,
  runMigrationDryRun,
} from "./migrationBatches.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

export async function getMigrationBatches(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({
      data: await listMigrationBatches(),
      pagination: { nextCursor: null, hasMore: false, limit: 50 },
    });
  } catch (error) {
    next(error);
  }
}

/** POST /migrations/dry-run — validasi CSV historis tanpa menulis data pasien. */
export async function postMigrationDryRun(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = migrationDryRunRequestSchema.parse(req.body);
    res.json({ data: await runMigrationDryRun(input.csv, input.period_months) });
  } catch (error) {
    next(error);
  }
}

/** POST /migrations/commit — BR-08 menolak keras selama DPIA_APPROVED=false. */
export async function postMigrationCommit(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = migrationCommitRequestSchema.parse(req.body ?? {});
    await commitMigration(mustAuth(req), input);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

/** Alias lama /migration-batches/:id/commit (kontrak yang sama, bukan 501). */
export async function postMigrationBatchCommit(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await commitMigration(mustAuth(req), {
      batch_code: String(req.params.id),
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
