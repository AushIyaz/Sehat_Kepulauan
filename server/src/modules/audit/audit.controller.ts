import type { NextFunction, Request, Response } from "express";
import { auditLogQuerySchema } from "@sehatkepulauan/shared";
import { listAuditLogs } from "./audit.service.js";

/** GET /audit-logs — read-only, hanya DINKES (US-DNK-05, dipasang di routes). */
export async function getAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = auditLogQuerySchema.parse(req.query);
    res.json(await listAuditLogs(query));
  } catch (error) {
    next(error);
  }
}
