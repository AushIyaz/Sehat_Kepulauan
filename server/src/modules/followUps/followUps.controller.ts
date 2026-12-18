import type { NextFunction, Request, Response } from "express";
import { createFollowUpSchema } from "@sehatkepulauan/shared";
import { createFollowUp, listFollowUps } from "./followUps.service.js";

export async function getFollowUps(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({
      data: await listFollowUps(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postFollowUp(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = createFollowUpSchema.parse(req.body);
    await createFollowUp(input);
    res.status(501).json({
      error: { code: "NOT_IMPLEMENTED", message: "Tindak lanjut adalah stub Iterasi 3." },
    });
  } catch (error) {
    next(error);
  }
}
