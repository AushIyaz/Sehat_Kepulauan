import type { NextFunction, Request, Response } from "express";
import { getHealthStatus } from "./health.service.js";

export async function getHealth(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json(await getHealthStatus());
  } catch (error) {
    next(error);
  }
}
