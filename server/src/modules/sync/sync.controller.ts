import type { NextFunction, Request, Response } from "express";
import { listSyncConflicts, receivePush } from "./sync.service.js";

export async function getSyncConflicts(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({
      data: await listSyncConflicts(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postSyncPush(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await receivePush(req.body);
    res.status(501).json({
      error: { code: "NOT_IMPLEMENTED", message: "Endpoint push sinkronisasi adalah stub." },
    });
  } catch (error) {
    next(error);
  }
}
