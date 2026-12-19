import type { NextFunction, Request, Response } from "express";
import {
  createTransportUpdateSchema,
  cursorPageQuerySchema,
  transportHistoryQuerySchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  createTransportUpdate,
  listTransportAssignments,
  listTransportHistory,
} from "./transport.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

/** GET /transport/assignments — guardrail US-TRP-01 (RBAC TRANSPORT di routes). */
export async function getTransportAssignments(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    res.json(await listTransportAssignments(query));
  } catch (error) {
    next(error);
  }
}

/** GET /transport/history — perjalanan selesai/dibatalkan, tanpa data klinis. */
export async function getTransportHistory(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = transportHistoryQuerySchema.parse(req.query);
    res.json(await listTransportHistory(query));
  } catch (error) {
    next(error);
  }
}

/** POST /transport/updates — status/posisi/ETA/cuaca (BR-07), idempoten. */
export async function postTransportUpdate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = createTransportUpdateSchema.parse(req.body);
    res.status(201).json({
      data: await createTransportUpdate(input, mustAuth(req)),
    });
  } catch (error) {
    next(error);
  }
}
