import type { NextFunction, Request, Response } from "express";
import { createReferralSchema } from "@sehatkepulauan/shared";
import { createReferral, listReferrals } from "./referrals.service.js";

export async function getReferrals(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({
      data: await listReferrals(),
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    });
  } catch (error) {
    next(error);
  }
}

export async function postReferral(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = createReferralSchema.parse(req.body);
    await createReferral(input);
    res.status(501).json({
      error: {
        code: "NOT_IMPLEMENTED",
        message: "Pembuatan rujukan adalah stub Iterasi 1 dan belum diimplementasikan.",
      },
    });
  } catch (error) {
    next(error);
  }
}
