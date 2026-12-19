import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  createFollowUpSchema,
  followUpQuerySchema,
  updateFollowUpSchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  completeFollowUp,
  createFollowUp,
  getFollowUpSummary as computeFollowUpSummary,
  listFollowUps,
} from "./followUps.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

const idSchema = z.string().uuid();

export async function getFollowUps(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = followUpQuerySchema.parse(req.query);
    res.json(await listFollowUps(query, mustAuth(req)));
  } catch (error) {
    next(error);
  }
}

export async function getFollowUpSummary(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ data: await computeFollowUpSummary(mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function patchFollowUp(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = idSchema.parse(req.params.id);
    const input = updateFollowUpSchema.parse(req.body);
    res.json({ data: await completeFollowUp(id, input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

/** POST /referrals/{id}/follow-ups (RS tujuan, setelah SERVED). */
export async function postReferralFollowUp(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const referralId = idSchema.parse(req.params.id);
    const input = createFollowUpSchema.parse(req.body);
    res.status(201).json({
      data: await createFollowUp(referralId, input, mustAuth(req)),
    });
  } catch (error) {
    next(error);
  }
}
