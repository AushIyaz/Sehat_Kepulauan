import type { NextFunction, Request, Response } from "express";
import { createTransportUpdateSchema } from "@sehatkepulauan/shared";
import { createTransportUpdate, listTransportUpdates } from "./transport.service.js";

export async function getTransportUpdates(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({
      data: await listTransportUpdates(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postTransportUpdate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = createTransportUpdateSchema.parse(req.body);
    await createTransportUpdate(input);
    res.status(501).json({
      error: { code: "NOT_IMPLEMENTED", message: "Pembaruan transport adalah stub Iterasi 1." },
    });
  } catch (error) {
    next(error);
  }
}
