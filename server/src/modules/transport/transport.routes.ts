import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getTransportAssignments,
  getTransportHistory,
  postTransportUpdate,
} from "./transport.controller.js";

/**
 * F12 transport laut manual. Semua endpoint TRANSPORT-only, tanpa data
 * klinis/PII pasien. Path kanonik: /transport/{assignments,history,updates}.
 */
export const transportRouter = Router();
transportRouter.use(requireAuth);
transportRouter.get(
  "/assignments",
  requireRole("TRANSPORT"),
  getTransportAssignments,
);
transportRouter.get(
  "/history",
  requireRole("TRANSPORT"),
  getTransportHistory,
);
transportRouter.post(
  "/updates",
  requireRole("TRANSPORT"),
  idempotency,
  postTransportUpdate,
);
