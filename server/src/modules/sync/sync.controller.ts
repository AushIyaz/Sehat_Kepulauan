import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  cursorPageQuerySchema,
  resolveSyncConflictSchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  listSyncConflicts,
  pullChanges,
  receivePush,
  resolveSyncConflict,
} from "./sync.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

export async function getSyncConflicts(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    res.json(await listSyncConflicts(query));
  } catch (error) {
    next(error);
  }
}

export async function postSyncPush(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ data: await receivePush(req.body, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function getSyncPull(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json(await pullChanges(req.query, mustAuth(req)));
  } catch (error) {
    next(error);
  }
}

export async function postResolveConflict(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const input = resolveSyncConflictSchema.parse(req.body);
    res.json({ data: await resolveSyncConflict(id, input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}
