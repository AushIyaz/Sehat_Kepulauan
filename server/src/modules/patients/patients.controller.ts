import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  createPatientSchema,
  matchCheckRequestSchema,
  mergePatientSchema,
} from "@sehatkepulauan/shared";
import type { AuthContext } from "../../middleware/auth.js";
import { ApiError } from "../../middleware/errorHandler.js";
import {
  createPatient,
  getPatient,
  matchCheck,
  mergePatients,
} from "./patients.service.js";

function mustAuth(req: Request): AuthContext {
  if (!req.authUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Token akses diperlukan.");
  }
  return req.authUser;
}

export async function postMatchCheck(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = matchCheckRequestSchema.parse(req.body);
    res.json({ data: await matchCheck(input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function postPatient(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = createPatientSchema.parse(req.body);
    res.status(201).json({ data: await createPatient(input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

const patientIdSchema = z.string().uuid();

export async function getPatientById(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = patientIdSchema.parse(req.params.id);
    res.json({ data: await getPatient(id, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}

export async function postMergePatient(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = mergePatientSchema.parse(req.body);
    res.json({ data: await mergePatients(input, mustAuth(req)) });
  } catch (error) {
    next(error);
  }
}
