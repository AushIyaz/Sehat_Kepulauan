import type { NextFunction, Request, Response } from "express";
import { getMovDashboard } from "./dashboard.service.js";

export async function getMov(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json({ data: await getMovDashboard() });
  } catch (error) {
    next(error);
  }
}
