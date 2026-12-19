import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { upsertClinicalSummarySchema } from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  getClinicalSummary,
  getClinicalSummaryPrefill,
  upsertClinicalSummary,
} from "./clinicalSummaries.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

const referralIdSchema = z.string().uuid();

export async function getSummary(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    res.json({ data: await getClinicalSummary(id, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function getPrefill(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    res.json({ data: await getClinicalSummaryPrefill(id, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function putSummary(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = referralIdSchema.parse(req.params.id);
    const input = upsertClinicalSummarySchema.parse(req.body);
    res.json({ data: await upsertClinicalSummary(id, input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}
