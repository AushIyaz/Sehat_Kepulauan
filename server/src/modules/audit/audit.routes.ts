import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { getAuditLogs } from "./audit.controller.js";

/**
 * Audit log read-only (F8/US-DNK-05): hanya aktor pengawas DINKES.
 * Sengaja TIDAK ada route POST/PATCH/DELETE — `audit_logs` append-only.
 */
export const auditRouter = Router();
auditRouter.get("/", requireAuth, requireRole("DINKES"), getAuditLogs);
