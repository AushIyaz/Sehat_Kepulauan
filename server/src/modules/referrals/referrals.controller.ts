import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  createReferralSchema,
  cursorPageQuerySchema,
  referralListQuerySchema,
  referralStatusUpdateSchema,
  supplementReferralSchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  createReferral,
  getReferral,
  getReferralSummary,
  listOperations,
  listReferrals,
  supplementReferral,
  updateReferralStatus,
} from "./referrals.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

const referralIdSchema = z.string().uuid();

export async function getReferrals(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = referralListQuerySchema.parse(req.query);
    res.json(await listReferrals(query, mustAuth(req)));
  } catch (error) {
    next(error);
  }
}

export async function getReferralById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    res.json({ data: await getReferral(id, mustAuth(req)) });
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
    res.status(201).json({ data: await createReferral(input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function patchReferralStatus(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    const input = referralStatusUpdateSchema.parse(req.body);
    res.json({ data: await updateReferralStatus(id, input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function patchReferralSupplement(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    const input = supplementReferralSchema.parse(req.body);
    res.json({ data: await supplementReferral(id, input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function getOperations(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = cursorPageQuerySchema.parse(req.query);
    res.json(await listOperations(query, mustAuth(req)));
  } catch (error) {
    next(error);
  }
}

export async function getSummary(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ data: await getReferralSummary(mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}
